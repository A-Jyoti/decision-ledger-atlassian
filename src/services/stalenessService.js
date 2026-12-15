import { Queue } from '@forge/events';
import {
  DECISION_STATUSES,
  evaluateDecisionStaleness,
} from '../domain/decisionModel.js';
import { fetchJiraIssuesMap } from './atlassianContextService.js';
import {
  appendAuditEvent,
  getDecisionById,
  listAllDecisions,
  upsertDecision,
} from './storageService.js';

const auditQueue = new Queue({ key: 'staleness-audit-queue' });

/**
 * Audit one or all stored decisions against review dates and live Jira issue statuses.
 * @param {object} [options]
 * @param {string} [options.decisionId]
 * @param {boolean} [options.runLiveScan=true]
 * @param {boolean} [options.useAppAuth=false]
 * @param {string} [options.actor='staleness-scanner']
 * @returns {Promise<{scanned: number, updated: number, summary: object, decisions: object[]}>}
 */
export async function auditDecisionsStaleness(options = {}) {
  const {
    decisionId = null,
    runLiveScan = true,
    useAppAuth = false,
    actor = 'staleness-scanner',
  } = options;

  const targets = decisionId
    ? [await getDecisionById(decisionId)].filter(Boolean)
    : await listAllDecisions();

  if (targets.length === 0) {
    return {
      scanned: 0,
      updated: 0,
      summary: { FRESH: 0, NEEDS_REVIEW: 0, STALE: 0, SUPERSEDED: 0 },
      decisions: [],
    };
  }

  let liveIssues = {};
  if (runLiveScan) {
    const allIssueKeys = targets.flatMap((d) => d.linkedIssueKeys || []);
    liveIssues = await fetchJiraIssuesMap(allIssueKeys, useAppAuth);
  }

  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);
  const updatedDecisions = [];
  let updatedCount = 0;

  for (const decision of targets) {
    const evalResult = evaluateDecisionStaleness(decision, {
      referenceDate: todayIso,
      liveIssues,
    });

    // Capture baseline Jira status if not yet recorded
    const nextBaseline = { ...(decision.baselineIssueStates || {}) };
    let baselineUpdated = false;
    for (const key of decision.linkedIssueKeys || []) {
      if (!nextBaseline[key] && liveIssues[key]?.statusName) {
        nextBaseline[key] = liveIssues[key].statusName;
        baselineUpdated = true;
      }
    }

    if (evalResult.changed || baselineUpdated) {
      const saved = await upsertDecision({
        ...decision,
        status: evalResult.status,
        stalenessReasons: evalResult.reasons,
        baselineIssueStates: nextBaseline,
        lastScannedAt: nowIso,
      });
      updatedDecisions.push(saved);
      if (evalResult.changed) {
        updatedCount += 1;
        await appendAuditEvent({
          actor,
          type: 'STALENESS_CHANGED',
          decisionId: saved.id,
          message: `${saved.id} -> ${saved.status}${evalResult.reasons[0] ? `: ${evalResult.reasons[0]}` : ''}`,
        });
      }
    } else {
      updatedDecisions.push(decision);
    }
  }

  const allCurrent = decisionId ? await listAllDecisions() : updatedDecisions;
  const summary = {
    FRESH: 0,
    NEEDS_REVIEW: 0,
    STALE: 0,
    SUPERSEDED: 0,
  };
  for (const d of allCurrent) {
    if (summary[d.status] !== undefined) {
      summary[d.status] += 1;
    }
  }

  return {
    scanned: targets.length,
    updated: updatedCount,
    summary,
    decisions: updatedDecisions,
  };
}

/**
 * Push a background staleness scan job onto the Forge async Queue (900s consumer limit).
 * @param {object} [payload]
 * @returns {Promise<{queued: boolean, jobId: string}>}
 */
export async function enqueueStalenessScan(payload = {}) {
  const result = await auditQueue.push({
    body: {
      decisionId: payload.decisionId || null,
      runLiveScan: payload.runLiveScan !== false,
      actor: payload.actor || 'async-queue',
    },
  });
  return { queued: true, jobId: result?.jobId || 'queued' };
}

/**
 * Mark a decision as reviewed/fresh or superseded with explicit audit trail.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function markDecisionReviewed({
  decisionId,
  newStatus = DECISION_STATUSES.FRESH,
  nextReviewDate,
  reviewNotes = '',
  actor = 'reviewer',
}) {
  const existing = await getDecisionById(decisionId);
  if (!existing) {
    throw new Error(`Decision "${decisionId}" not found.`);
  }

  const targetStatus =
    newStatus === DECISION_STATUSES.SUPERSEDED
      ? DECISION_STATUSES.SUPERSEDED
      : DECISION_STATUSES.FRESH;

  const defaultNextDate = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  const resolvedDate = nextReviewDate || defaultNextDate;

  // Refresh baseline Jira statuses on review so current Jira state becomes the new baseline
  const liveIssues = await fetchJiraIssuesMap(existing.linkedIssueKeys || [], false);
  const refreshedBaseline = { ...(existing.baselineIssueStates || {}) };
  for (const [k, issue] of Object.entries(liveIssues)) {
    if (issue?.statusName) refreshedBaseline[k] = issue.statusName;
  }

  const updated = await upsertDecision({
    ...existing,
    status: targetStatus,
    reviewDate: resolvedDate,
    stalenessReasons: [],
    baselineIssueStates: refreshedBaseline,
    lastReviewedAt: new Date().toISOString(),
    reviewNotes: String(reviewNotes || '').trim(),
  });

  await appendAuditEvent({
    actor,
    type: 'DECISION_REVIEWED',
    decisionId: updated.id,
    message: `${updated.id} marked ${updated.status} until ${updated.reviewDate}.${reviewNotes ? ` Notes: ${reviewNotes}` : ''}`,
  });

  return updated;
}
