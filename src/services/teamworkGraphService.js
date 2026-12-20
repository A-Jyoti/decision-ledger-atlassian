import api from '@forge/api';
import { fetchConfluencePageSummary, fetchJiraIssueSummary } from './atlassianContextService.js';

const GRAPH_USER_WORK_QUERY = `
  query DecisionLedger_UserWork($userId: ID!) {
    atlassianUserWorkItems(userId: $userId, roles: [ASSIGNED, CREATED, UPDATED], first: 10) {
      edges {
        node {
          __typename
          ... on JiraWorkItem {
            id
            key
            summary
            status {
              name
            }
            webUrl
          }
        }
      }
    }
  }
`;

const GRAPH_USER_RECENT_PAGES_QUERY = `
  query DecisionLedger_RecentPages($userId: ID!) {
    atlassianUserRecentlyViewed(userId: $userId, since: "P30D", first: 10) {
      edges {
        node {
          __typename
          ... on ConfluencePage {
            id
            title
            webUrl
          }
        }
      }
    }
  }
`;

/**
 * Execute a Teamwork Graph curated GraphQL query safely.
 * Returns { ok, data, errors, latencyMs } without throwing on scope/preview errors.
 */
async function tryTeamworkGraphQuery(query, variables, operationName) {
  const startedAt = Date.now();
  try {
    const response = await api.asUser().requestTeamworkGraph(query, variables, operationName);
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
 * Uses Teamwork Graph curated queries first, with deterministic REST enrichment so lineage
 * remains complete across Jira, Confluence, and Owners.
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
  let executedQuery = GRAPH_USER_WORK_QUERY.trim();

  // 1. Attempt Teamwork Graph curated queries when accountId is available
  const targetUserId = decision.ownerAccountId || options.accountId;
  if (targetUserId) {
    const userAri = targetUserId.startsWith('ari:')
      ? targetUserId
      : `ari:cloud:identity::user/${targetUserId}`;

    const [workGraph, pagesGraph] = await Promise.all([
      tryTeamworkGraphQuery(GRAPH_USER_WORK_QUERY, { userId: userAri }, 'DecisionLedger_UserWork'),
      tryTeamworkGraphQuery(GRAPH_USER_RECENT_PAGES_QUERY, { userId: userAri }, 'DecisionLedger_RecentPages'),
    ]);

    totalLatencyMs += workGraph.latencyMs + pagesGraph.latencyMs;

    if (workGraph.ok && workGraph.data) {
      graphUsed = true;
      const workEdges = workGraph.data.atlassianUserWorkItems?.edges || [];
      for (const edge of workEdges.slice(0, 5)) {
        const item = edge?.node;
        if (item && (item.id || item.key)) {
          const itemLabel = item.key ? `${item.key}: ${item.summary || ''}`.trim() : item.summary || item.id;
          nodes.push({
            id: item.id || item.key,
            type: 'GraphJiraWorkItem',
            label: itemLabel,
            status: item.status?.name || 'Connected Work',
          });
          edges.push({
            from: `owner:${decision.ownerName}`,
            relation: 'TEAMWORK_GRAPH_LINK',
            to: item.id || item.key,
          });
        }
      }
      graphDiagnostics.push(
        `Teamwork Graph atlassianUserWorkItems succeeded (${workEdges.length} work item(s), ${workGraph.latencyMs}ms).`
      );
    } else {
      graphDiagnostics.push(
        `Teamwork Graph work-items query fallback: ${workGraph.errors.map((e) => e.message).join('; ')}`
      );
    }

    if (pagesGraph.ok && pagesGraph.data) {
      graphUsed = true;
      const pageEdges = pagesGraph.data.atlassianUserRecentlyViewed?.edges || [];
      for (const edge of pageEdges.slice(0, 5)) {
        const pageNode = edge?.node;
        if (pageNode && pageNode.__typename === 'ConfluencePage') {
          nodes.push({
            id: pageNode.id,
            type: 'GraphConfluencePage',
            label: pageNode.title || pageNode.id,
            status: 'Recently Viewed',
          });
          edges.push({
            from: `owner:${decision.ownerName}`,
            relation: 'VIEWED_IN_GRAPH',
            to: pageNode.id,
          });
        }
      }
      graphDiagnostics.push(
        `Teamwork Graph atlassianUserRecentlyViewed succeeded (${pageEdges.length} item(s), ${pagesGraph.latencyMs}ms).`
      );
    } else {
      graphDiagnostics.push(
        `Teamwork Graph recent-pages query fallback: ${pagesGraph.errors.map((e) => e.message).join('; ')}`
      );
    }
  }

  // 2. Always enrich with deterministic Jira & Confluence REST links so lineage is complete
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
