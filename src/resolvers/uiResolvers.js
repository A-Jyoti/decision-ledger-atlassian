import Resolver from '@forge/resolver';
import { filterDecisions, normalizeIssueKeys } from '../domain/decisionModel.js';
import {
  discoverWorkspaceSeedContext,
  fetchJiraIssuesMap,
} from '../services/atlassianContextService.js';
import {
  auditDecisionsStaleness,
  enqueueStalenessScan,
  markDecisionReviewed,
} from '../services/stalenessService.js';
import {
  appendAuditEvent,
  getAuditEvents,
  getDecisionById,
  getDecisionByMacroId,
  listAllDecisions,
  seedDemoDecisions,
  upsertDecision,
} from '../services/storageService.js';
import { traceDecisionGraph } from '../services/teamworkGraphService.js';

const ResolverClass = Resolver?.default || Resolver;
const resolver = new ResolverClass();

resolver.define('getSpaceLedger', async ({ payload, context }) => {
  const all = await listAllDecisions();
  const filtered = filterDecisions(all, {
    query: payload?.query,
    issueKey: payload?.issueKey,
    status: payload?.status,
  });
  const auditLog = await getAuditEvents();

  return {
    decisions: filtered,
    totalCount: all.length,
    auditLog: auditLog.slice(0, 15),
    context: {
      spaceKey: context?.extension?.space?.key || null,
      cloudId: context?.cloudId || null,
      accountId: context?.accountId || null,
    },
  };
});

resolver.define('getIssueDecisions', async ({ payload, context }) => {
  const issueKey = String(
    payload?.issueKey || context?.extension?.issue?.key || ''
  )
    .trim()
    .toUpperCase();

  const all = await listAllDecisions();
  const governing = issueKey ? filterDecisions(all, { issueKey }) : all;
  const liveIssues = issueKey ? await fetchJiraIssuesMap([issueKey], false) : {};

  return {
    issueKey,
    liveIssue: issueKey ? liveIssues[issueKey] || null : null,
    governingDecisions: governing,
    totalLedgerCount: all.length,
  };
});

resolver.define('getMacroDecision', async ({ payload, context }) => {
  const macroId = context?.extension?.macro?.id || payload?.macroId || null;
  const configDecisionId = context?.extension?.config?.decisionId || payload?.decisionId || null;
  const contentId = context?.extension?.content?.id || null;
  const spaceKey = context?.extension?.space?.key || null;

  const all = await listAllDecisions();
  let decision = null;
  if (configDecisionId) {
    decision = await getDecisionById(configDecisionId);
  }
  if (!decision && macroId) {
    decision = await getDecisionByMacroId(macroId);
  }
  if (!decision && contentId) {
    decision = all.find((d) => String(d.confluencePageId) === String(contentId)) || null;
  }

  return {
    decision,
    availableDecisions: all.slice(0, 12).map((d) => ({ id: d.id, title: d.title, status: d.status })),
    macroId,
    contentId,
    spaceKey,
  };
});

resolver.define('linkMacroDecision', async ({ payload, context }) => {
  const existing = await getDecisionById(payload?.decisionId);
  if (!existing) {
    return { ok: false, error: `Decision "${payload?.decisionId}" not found.` };
  }
  const updated = await upsertDecision({
    ...existing,
    macroId: payload?.macroId || context?.extension?.macro?.id || existing.macroId,
    confluencePageId: context?.extension?.content?.id || existing.confluencePageId,
    spaceKey: context?.extension?.space?.key || existing.spaceKey,
  });
  return { ok: true, decision: updated };
});

resolver.define('saveDecision', async ({ payload, context }) => {
  const linkedIssueKeys = normalizeIssueKeys(payload?.linkedIssueKeys);
  const liveIssues = await fetchJiraIssuesMap(linkedIssueKeys, false);
  const baselineIssueStates = {};
  for (const [k, v] of Object.entries(liveIssues)) {
    if (v?.statusName) baselineIssueStates[k] = v.statusName;
  }

  const saved = await upsertDecision({
    ...payload,
    linkedIssueKeys,
    baselineIssueStates,
    ownerAccountId: payload?.ownerAccountId || context?.accountId || null,
    confluencePageId: payload?.confluencePageId || context?.extension?.content?.id || null,
    spaceKey: payload?.spaceKey || context?.extension?.space?.key || null,
    macroId: payload?.macroId || context?.extension?.macro?.id || null,
  });

  await appendAuditEvent({
    actor: context?.accountId || 'ui-user',
    type: payload?.id ? 'DECISION_UPDATED' : 'DECISION_CREATED',
    decisionId: saved.id,
    message: `Saved ${saved.id}: "${saved.title}" (review ${saved.reviewDate}).`,
  });

  return { ok: true, decision: saved };
});

resolver.define('runStalenessScan', async ({ payload, context }) => {
  const result = await auditDecisionsStaleness({
    decisionId: payload?.decisionId || null,
    runLiveScan: true,
    useAppAuth: false,
    actor: context?.accountId ? `ui:${context.accountId}` : 'manual-scan',
  });
  return result;
});

resolver.define('enqueueBackgroundScan', async ({ context }) => {
  try {
    return await enqueueStalenessScan({
      runLiveScan: true,
      actor: context?.accountId ? `queue:${context.accountId}` : 'queue-scan',
    });
  } catch (err) {
    return {
      queued: false,
      error: err?.message || 'Queue push failed',
    };
  }
});

resolver.define('markReviewed', async ({ payload, context }) => {
  const updated = await markDecisionReviewed({
    decisionId: payload.decisionId,
    newStatus: payload.newStatus || 'FRESH',
    nextReviewDate: payload.nextReviewDate,
    reviewNotes: payload.reviewNotes || '',
    actor: context?.accountId ? `ui:${context.accountId}` : 'reviewer',
  });
  return { ok: true, decision: updated };
});

resolver.define('getGraphProof', async ({ payload, context }) => {
  const decision = await getDecisionById(payload?.decisionId);
  if (!decision) {
    return { ok: false, error: `Decision ${payload?.decisionId} not found.` };
  }
  const graphProof = await traceDecisionGraph(decision, {
    cloudId: context?.cloudId || null,
    accountId: context?.accountId || null,
  });
  return { ok: true, graphProof };
});

resolver.define('seedDemoData', async ({ payload, context }) => {
  const discovered = await discoverWorkspaceSeedContext();
  const decisions = await seedDemoDecisions({
    spaceKey: context?.extension?.space?.key || discovered.spaceKey,
    pageId: context?.extension?.content?.id || discovered.pageId,
    primaryIssueKey: payload?.issueKey || context?.extension?.issue?.key || discovered.primaryIssueKey,
    primaryIssueStatus: discovered.primaryIssueStatus,
    secondaryIssueKey: discovered.secondaryIssueKey,
    ownerAccountId: context?.accountId || null,
    actor: context?.accountId || 'demo-seeder',
  });
  return {
    ok: true,
    seededCount: decisions.length,
    discoveredContext: discovered,
    decisions,
  };
});

export const resolverDefinitions = resolver.getDefinitions();
