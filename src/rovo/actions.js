import { filterDecisions, normalizeIssueKeys } from '../domain/decisionModel.js';
import { fetchJiraIssuesMap } from '../services/atlassianContextService.js';
import { auditDecisionsStaleness, markDecisionReviewed } from '../services/stalenessService.js';
import {
  appendAuditEvent,
  getDecisionById,
  listAllDecisions,
  upsertDecision,
} from '../services/storageService.js';
import { traceDecisionGraph } from '../services/teamworkGraphService.js';

/**
 * Resolve moduleKey across Rovo Agent and Rovo MCP invocation shapes.
 */
function resolveActionKey(payload, context) {
  return (
    payload?.context?.moduleKey ||
    context?.moduleKey ||
    context?.extension?.moduleKey ||
    payload?.actionKey ||
    ''
  );
}

function resolveCloudAndAccount(payload, context) {
  return {
    cloudId: payload?.context?.cloudId || context?.cloudId || null,
    accountId: payload?.context?.accountId || context?.accountId || null,
    issueKey: payload?.context?.issueKey || context?.extension?.issue?.key || null,
    contentId: payload?.context?.contentId || context?.extension?.content?.id || null,
  };
}

/**
 * Action: find-decisions
 */
export async function handleFindDecisions(payload = {}, context = {}) {
  const env = resolveCloudAndAccount(payload, context);
  const all = await listAllDecisions();
  const effectiveIssueKey = payload.issueKey || (!payload.query && !payload.status ? env.issueKey : '');
  const matched = filterDecisions(all, {
    query: payload.query,
    issueKey: effectiveIssueKey,
    status: payload.status,
  });

  return {
    ok: true,
    totalInLedger: all.length,
    matchCount: matched.length,
    filtersApplied: {
      query: payload.query || null,
      issueKey: effectiveIssueKey || null,
      status: payload.status || null,
    },
    decisions: matched.map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status,
      ownerName: d.ownerName,
      ownerTeam: d.ownerTeam,
      summary: d.summary,
      alternatives: d.alternatives,
      assumptions: d.assumptions,
      reviewDate: d.reviewDate,
      linkedIssueKeys: d.linkedIssueKeys,
      confluencePageId: d.confluencePageId,
      stalenessReasons: d.stalenessReasons,
      updatedAt: d.updatedAt,
    })),
  };
}

/**
 * Action: check-staleness
 */
export async function handleCheckStaleness(payload = {}, context = {}) {
  const env = resolveCloudAndAccount(payload, context);
  const runLiveScan = payload.runLiveScan !== false;
  const audit = await auditDecisionsStaleness({
    decisionId: payload.decisionId || null,
    runLiveScan,
    useAppAuth: false,
    actor: env.accountId ? `rovo:${env.accountId}` : 'rovo-agent',
  });

  return {
    ok: true,
    scanned: audit.scanned,
    updated: audit.updated,
    summary: audit.summary,
    staleDecisions: audit.decisions
      .filter((d) => d.status === 'STALE' || d.status === 'NEEDS_REVIEW')
      .map((d) => ({
        id: d.id,
        title: d.title,
        status: d.status,
        ownerName: d.ownerName,
        reviewDate: d.reviewDate,
        linkedIssueKeys: d.linkedIssueKeys,
        stalenessReasons: d.stalenessReasons,
        assumptions: d.assumptions,
      })),
  };
}

/**
 * Action: explain-decision-graph
 */
export async function handleExplainDecisionGraph(payload = {}, context = {}) {
  const env = resolveCloudAndAccount(payload, context);
  let decision = payload.decisionId ? await getDecisionById(payload.decisionId) : null;

  if (!decision && env.issueKey) {
    const all = await listAllDecisions();
    decision = filterDecisions(all, { issueKey: env.issueKey })[0] || null;
  }
  if (!decision && !payload.decisionId) {
    const all = await listAllDecisions();
    decision = all[0] || null;
  }

  if (!decision) {
    return {
      ok: false,
      error: `Decision "${payload.decisionId || 'unspecified'}" not found in the ledger.`,
    };
  }

  const graphProof = await traceDecisionGraph(decision, {
    cloudId: env.cloudId,
    accountId: env.accountId,
  });

  return {
    ok: true,
    decision: {
      id: decision.id,
      title: decision.title,
      status: decision.status,
      summary: decision.summary,
      ownerName: decision.ownerName,
      ownerTeam: decision.ownerTeam,
      alternatives: decision.alternatives,
      assumptions: decision.assumptions,
      reviewDate: decision.reviewDate,
      stalenessReasons: decision.stalenessReasons,
    },
    graphProof,
  };
}

/**
 * Action: record-decision
 */
export async function handleRecordDecision(payload = {}, context = {}) {
  const env = resolveCloudAndAccount(payload, context);
  if (!payload.title || !String(payload.title).trim()) {
    return { ok: false, error: 'Missing required input: title' };
  }

  const linkedIssueKeys = normalizeIssueKeys(
    payload.linkedIssueKeys || (env.issueKey ? [env.issueKey] : [])
  );
  const liveIssues = await fetchJiraIssuesMap(linkedIssueKeys, false);
  const baselineIssueStates = {};
  for (const [k, v] of Object.entries(liveIssues)) {
    if (v?.statusName) baselineIssueStates[k] = v.statusName;
  }

  const saved = await upsertDecision({
    title: payload.title,
    ownerName: payload.ownerName || 'Cross-Functional Owner',
    ownerAccountId: env.accountId,
    summary: payload.summary || '',
    alternatives: payload.alternatives || '',
    assumptions: payload.assumptions || '',
    reviewDate: payload.reviewDate,
    linkedIssueKeys,
    baselineIssueStates,
    confluencePageId: payload.confluencePageId || env.contentId || null,
  });

  await appendAuditEvent({
    actor: env.accountId ? `rovo:${env.accountId}` : 'rovo-agent',
    type: 'DECISION_RECORDED',
    decisionId: saved.id,
    message: `Recorded decision ${saved.id}: "${saved.title}" (review ${saved.reviewDate}).`,
  });

  return {
    ok: true,
    message: `Decision ${saved.id} recorded successfully.`,
    decision: saved,
  };
}

/**
 * Action: mark-decision-reviewed
 */
export async function handleMarkDecisionReviewed(payload = {}, context = {}) {
  const env = resolveCloudAndAccount(payload, context);
  if (!payload.decisionId) {
    return { ok: false, error: 'Missing required input: decisionId' };
  }

  const updated = await markDecisionReviewed({
    decisionId: payload.decisionId,
    newStatus: payload.newStatus || 'FRESH',
    nextReviewDate: payload.nextReviewDate,
    reviewNotes: payload.reviewNotes || '',
    actor: env.accountId ? `rovo:${env.accountId}` : 'rovo-agent',
  });

  return {
    ok: true,
    message: `Decision ${updated.id} updated to ${updated.status} (next review ${updated.reviewDate}).`,
    decision: updated,
  };
}

const ACTION_DISPATCH = {
  'find-decisions': handleFindDecisions,
  'check-staleness': handleCheckStaleness,
  'explain-decision-graph': handleExplainDecisionGraph,
  'record-decision': handleRecordDecision,
  'mark-decision-reviewed': handleMarkDecisionReviewed,
};

/**
 * Single Forge function entrypoint for all Rovo Agent & MCP actions.
 */
export async function dispatchRovoAction(payload, context) {
  const rawKey = resolveActionKey(payload, context);
  // Support both bare module keys and prefixed ARI/extension keys ending in "--<key>" or "/<key>"
  const matchedKey =
    Object.keys(ACTION_DISPATCH).find(
      (k) => rawKey === k || rawKey.endsWith(`/${k}`) || rawKey.endsWith(`--${k}`)
    ) || '';

  const handler = ACTION_DISPATCH[matchedKey];
  if (!handler) {
    return {
      ok: false,
      error: `Unknown action key "${rawKey}". Supported actions: ${Object.keys(ACTION_DISPATCH).join(', ')}`,
    };
  }

  try {
    return await handler(payload, context);
  } catch (err) {
    return {
      ok: false,
      action: matchedKey,
      error: err?.message || 'Action execution failed',
    };
  }
}
