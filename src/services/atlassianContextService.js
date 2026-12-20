import api, { route } from '@forge/api';

/**
 * Fetch live Jira issue details for a single issue key.
 * Falls back gracefully when an issue does not exist or permissions are missing.
 * @param {string} issueKey
 * @param {boolean} [useAppAuth=false]
 * @returns {Promise<object|null>}
 */
export async function fetchJiraIssueSummary(issueKey, useAppAuth = false) {
  if (!issueKey) return null;
  try {
    const client = useAppAuth ? api.asApp() : api.asUser();
    const res = await client.requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,status,assignee,issuetype,priority,updated`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) {
      return {
        key: issueKey,
        found: false,
        error: `Jira REST ${res.status}`,
      };
    }
    const data = await res.json();
    const fields = data.fields || {};
    return {
      id: data.id,
      key: data.key || issueKey,
      found: true,
      summary: fields.summary || '',
      issueType: fields.issuetype?.name || 'Issue',
      statusName: fields.status?.name || 'Unknown',
      statusCategoryKey: fields.status?.statusCategory?.key || '',
      assigneeName: fields.assignee?.displayName || 'Unassigned',
      assigneeAccountId: fields.assignee?.accountId || null,
      updated: fields.updated || null,
    };
  } catch (err) {
    return {
      key: issueKey,
      found: false,
      error: err?.message || 'Failed to query Jira REST API',
    };
  }
}

/**
 * Fetch live Jira issue summaries for multiple keys in parallel.
 * @param {string[]} issueKeys
 * @param {boolean} [useAppAuth=false]
 * @returns {Promise<Record<string, object>>}
 */
export async function fetchJiraIssuesMap(issueKeys, useAppAuth = false) {
  const unique = [...new Set((issueKeys || []).filter(Boolean))];
  const entries = await Promise.all(
    unique.map(async (key) => [key, await fetchJiraIssueSummary(key, useAppAuth)])
  );
  const out = {};
  for (const [key, val] of entries) {
    if (val && val.found) {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Fetch Confluence page metadata using REST API v2.
 * @param {string} pageId
 * @param {boolean} [useAppAuth=false]
 * @returns {Promise<object|null>}
 */
export async function fetchConfluencePageSummary(pageId, useAppAuth = false) {
  if (!pageId) return null;
  try {
    const client = useAppAuth ? api.asApp() : api.asUser();
    const res = await client.requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return { id: String(pageId), found: false, error: `Confluence REST ${res.status}` };
    }
    const page = await res.json();
    return {
      id: String(page.id || pageId),
      found: true,
      title: page.title || 'Untitled Page',
      status: page.status || 'current',
      spaceId: page.spaceId || null,
      authorId: page.authorId || null,
      versionNumber: page.version?.number || 1,
      webUrl: page._links?.webui || null,
    };
  } catch (err) {
    return { id: String(pageId), found: false, error: err?.message || 'Confluence API error' };
  }
}

/**
 * Discover first accessible Jira project/issue and Confluence space/page for zero-friction demo seeding.
 * @returns {Promise<object>}
 */
export async function discoverWorkspaceSeedContext() {
  const ctx = {
    primaryIssueKey: 'BIZ-1',
    primaryIssueStatus: 'To Do',
    secondaryIssueKey: 'BIZ-2',
    spaceKey: 'OPS',
    pageId: null,
  };

  try {
    const jiraRes = await api.asUser().requestJira(
      route`/rest/api/3/search/jql`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jql: 'updated >= -365d ORDER BY updated DESC',
          maxResults: 2,
          fields: ['summary', 'status'],
        }),
      }
    );
    if (jiraRes.ok) {
      const jiraData = await jiraRes.json();
      const issues = jiraData.issues || [];
      if (issues[0]) {
        ctx.primaryIssueKey = issues[0].key;
        ctx.primaryIssueStatus = issues[0].fields?.status?.name || 'To Do';
      }
      if (issues[1]) {
        ctx.secondaryIssueKey = issues[1].key;
      } else if (issues[0]) {
        ctx.secondaryIssueKey = issues[0].key;
      }
    }
  } catch {
    // Keep synthetic fallback keys
  }

  try {
    const confRes = await api.asUser().requestConfluence(route`/wiki/api/v2/pages?limit=1`, {
      headers: { Accept: 'application/json' },
    });
    if (confRes.ok) {
      const confData = await confRes.json();
      const firstPage = confData.results?.[0];
      if (firstPage?.id) {
        ctx.pageId = String(firstPage.id);
      }
    }
  } catch {
    // Keep null pageId
  }

  return ctx;
}
