import api from '@forge/api';
import { fetchConfluencePageSummary, fetchJiraIssueSummary } from './atlassianContextService.js';

const GRAPH_USER_CONTEXT_QUERY = `
  query DecisionLedgerUserContext($userId: ID!) {
    atlassianUserWorkItems(userId: $userId, roles: [ASSIGNED, CREATED, UPDATED], first: 8) {
      edges {
        node {
          ... on JiraWorkItem {
            id
            title
          }
        }
      }
    }
    atlassianUserContent(userId: $userId, first: 8) {
      edges {
        node {
          ... on ConfluencePage {
            id
            title
          }
        }
      }
    }
  }
`;

const GRAPH_PAGE_OWNERS_QUERY = `
  query DecisionLedgerPageLineage($pageId: ID!) {
    confluencePageOwners(id: $pageId) {
      edges {
        node {
          id
          name
        }
      }
    }
    confluencePageContributors(id: $pageId) {
      edges {
        node {
          id
          name
        }
      }
    }
  }
`;

/**
 * Execute a Teamwork Graph curated GraphQL query safely.
 * Returns { ok, data, errors } without throwing on scope/preview errors.
 */
async function tryTeamworkGraphQuery(query, variables) {
  const startedAt = Date.now();
  try {
    const response = await api.asUser().requestTeamworkGraph(query, variables);
    const json = await response.json();
    const latencyMs = Date.now() - startedAt;
    if (!response.ok || (Array.isArray(json?.errors) && json.errors.length > 0)) {
      return {
        ok: false,
        latencyMs,
        data: json?.data || null,
        errors: json?.errors || [{ message: `HTTP ${response.status}` }],
      };
    }
    return { ok: true, latencyMs, data: json?.data || {}, errors: [] };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      data: null,
      errors: [{ message: err?.message || 'Teamwork Graph request failed' }],
    };
  }
}

/**
 * Build a transparent Graph Proof trace for a decision across Jira, Confluence, and People.
 * Uses Teamwork Graph curated queries first, with deterministic REST fallback so the app
 * never breaks if a tenant admin hasn't enabled every Preview graph scope yet.
 *
 * @param {object} decision
 * @param {object} [options]
 * @param {string} [options.cloudId]
 * @param {string} [options.accountId]
 * @returns {Promise<object>}
 */
export async function traceDecisionGraph(decision, options = {}) {
  const nodes = [
    {
      id: decision.id,
      type: 'Decision',
      label: `${decision.id}: ${decision.title}`,
      status: decision.status,
    },
    {
      id: `owner:${decision.ownerName}`,
      type: 'Person',
      label: decision.ownerName,
      status: decision.ownerTeam || 'Owner',
    },
  ];

  const edges = [
    { from: `owner:${decision.ownerName}`, relation: 'OWNS', to: decision.id },
  ];

  const graphDiagnostics = [];
  let graphUsed = false;
  let totalLatencyMs = 0;
  let executedQuery = GRAPH_USER_CONTEXT_QUERY.trim();

  // 1. Attempt Teamwork Graph Confluence Page Owners/Contributors query when pageId + cloudId exist
  if (decision.confluencePageId && options.cloudId) {
    const pageAri = `ari:cloud:confluence:${options.cloudId}:page/${decision.confluencePageId}`;
    const pageGraph = await tryTeamworkGraphQuery(GRAPH_PAGE_OWNERS_QUERY, { pageId: pageAri });
    totalLatencyMs += pageGraph.latencyMs;
    if (pageGraph.ok && pageGraph.data) {
      graphUsed = true;
      executedQuery = GRAPH_PAGE_OWNERS_QUERY.trim();
      const owners = pageGraph.data.confluencePageOwners?.edges || [];
      const contributors = pageGraph.data.confluencePageContributors?.edges || [];
      for (const edge of owners) {
        if (edge?.node) {
          const nodeId = edge.node.id || edge.node.name;
          nodes.push({ id: nodeId, type: 'GraphOwner', label: edge.node.name || nodeId, status: 'Page Owner' });
          edges.push({ from: nodeId, relation: 'OWNS_PAGE', to: `page:${decision.confluencePageId}` });
        }
      }
      for (const edge of contributors) {
        if (edge?.node) {
          const nodeId = edge.node.id || edge.node.name;
          nodes.push({ id: nodeId, type: 'GraphContributor', label: edge.node.name || nodeId, status: 'Contributor' });
          edges.push({ from: nodeId, relation: 'CONTRIBUTED_TO', to: `page:${decision.confluencePageId}` });
        }
      }
      graphDiagnostics.push(`Teamwork Graph confluencePageOwners succeeded (${pageGraph.latencyMs}ms).`);
    } else {
      graphDiagnostics.push(
        `Teamwork Graph page query fell back to REST: ${pageGraph.errors.map((e) => e.message).join('; ')}`
      );
    }
  }

  // 2. Attempt Teamwork Graph User Context query when accountId is available
  const targetUserId = decision.ownerAccountId || options.accountId;
  if (targetUserId) {
    const userAri = targetUserId.startsWith('ari:')
      ? targetUserId
      : `ari:cloud:identity::user/${targetUserId}`;
    const userGraph = await tryTeamworkGraphQuery(GRAPH_USER_CONTEXT_QUERY, { userId: userAri });
    totalLatencyMs += userGraph.latencyMs;
    if (userGraph.ok && userGraph.data) {
      graphUsed = true;
      const workEdges = userGraph.data.atlassianUserWorkItems?.edges || [];
      const contentEdges = userGraph.data.atlassianUserContent?.edges || [];
      for (const edge of workEdges.slice(0, 4)) {
        if (edge?.node) {
          nodes.push({
            id: edge.node.id,
            type: 'GraphWorkItem',
            label: edge.node.title || edge.node.id,
            status: 'Connected Work',
          });
          edges.push({ from: `owner:${decision.ownerName}`, relation: 'WORKS_ON', to: edge.node.id });
        }
      }
      for (const edge of contentEdges.slice(0, 4)) {
        if (edge?.node) {
          nodes.push({
            id: edge.node.id,
            type: 'GraphPage',
            label: edge.node.title || edge.node.id,
            status: 'Connected Content',
          });
        }
      }
      graphDiagnostics.push(`Teamwork Graph atlassianUserWorkItems succeeded (${userGraph.latencyMs}ms).`);
    } else {
      graphDiagnostics.push(
        `Teamwork Graph user query fell back to REST: ${userGraph.errors.map((e) => e.message).join('; ')}`
      );
    }
  }

  // 3. Always enrich with deterministic Jira & Confluence REST links so lineage is complete
  const issueResults = await Promise.all(
    (decision.linkedIssueKeys || []).map((key) => fetchJiraIssueSummary(key, false))
  );
  for (const issue of issueResults) {
    if (!issue) continue;
    const label = issue.found ? `${issue.key}: ${issue.summary}` : `${issue.key} (Linked Key)`;
    const status = issue.found ? issue.statusName : issue.error || 'Unresolved';
    nodes.push({ id: `jira:${issue.key}`, type: 'JiraIssue', label, status });
    edges.push({ from: decision.id, relation: 'GOVERNS', to: `jira:${issue.key}` });
    if (issue.found && issue.assigneeName && issue.assigneeName !== 'Unassigned') {
      nodes.push({ id: `assignee:${issue.assigneeName}`, type: 'Person', label: issue.assigneeName, status: 'Jira Assignee' });
      edges.push({ from: `jira:${issue.key}`, relation: 'ASSIGNED_TO', to: `assignee:${issue.assigneeName}` });
    }
  }

  if (decision.confluencePageId) {
    const page = await fetchConfluencePageSummary(decision.confluencePageId, false);
    nodes.push({
      id: `page:${decision.confluencePageId}`,
      type: 'ConfluencePage',
      label: page?.found ? page.title : decision.confluencePageTitle || `Page ${decision.confluencePageId}`,
      status: page?.found ? `v${page.versionNumber}` : 'Linked',
    });
    edges.push({ from: `page:${decision.confluencePageId}`, relation: 'DOCUMENTS', to: decision.id });
  }

  return {
    decisionId: decision.id,
    mode: graphUsed ? 'teamwork-graph' : 'rest-fallback',
    queryName: graphUsed ? 'TeamworkGraphCuratedTraversal' : 'DeterministicRestLineageFallback',
    queryText: executedQuery,
    scopesRequired: [
      'read:graph:issue:jira',
      'read:graph:page:confluence',
      'read:graph:user:atlassian',
    ],
    latencyMs: totalLatencyMs,
    nodes,
    edges,
    diagnostics: graphDiagnostics,
  };
}
