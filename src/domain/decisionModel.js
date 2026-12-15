/**
 * Pure domain model and deterministic staleness evaluation for Decision Ledger.
 */

export const DECISION_STATUSES = Object.freeze({
  FRESH: 'FRESH',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
  STALE: 'STALE',
  SUPERSEDED: 'SUPERSEDED',
});

const TERMINAL_DRIFT_CATEGORIES = new Set(['done', 'indeterminate']);

/**
 * Parse comma-separated values or arrays into a clean deduplicated string array.
 * @param {string|string[]|undefined|null} value
 * @returns {string[]}
 */
export function normalizeStringList(value) {
  if (!value) return [];
  const raw = Array.isArray(value) ? value : String(value).split(',');
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const trimmed = String(item || '').trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

/**
 * Normalize Jira issue keys to uppercase trimmed tokens.
 * @param {string|string[]|undefined|null} value
 * @returns {string[]}
 */
export function normalizeIssueKeys(value) {
  return normalizeStringList(value).map((k) => k.toUpperCase());
}

/**
 * Parse ISO date string (YYYY-MM-DD) into UTC midnight timestamp, or null if invalid.
 * @param {string|undefined|null} dateStr
 * @returns {number|null}
 */
export function parseIsoDateUtc(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const [, y, m, d] = match;
  const ts = Date.UTC(Number(y), Number(m) - 1, Number(d));
  return Number.isNaN(ts) ? null : ts;
}

/**
 * Compute days between nowDate (YYYY-MM-DD) and targetDate (YYYY-MM-DD).
 * Positive means targetDate is in the future; negative means overdue.
 * @param {string} targetDateStr
 * @param {string} [referenceDateStr]
 * @returns {number|null}
 */
export function daysUntilDate(targetDateStr, referenceDateStr) {
  const targetTs = parseIsoDateUtc(targetDateStr);
  if (targetTs === null) return null;
  const refStr = referenceDateStr || new Date().toISOString().slice(0, 10);
  const refTs = parseIsoDateUtc(refStr);
  if (refTs === null) return null;
  return Math.round((targetTs - refTs) / 86400000);
}

/**
 * Build a normalized Decision record from user/agent inputs.
 * @param {object} input
 * @param {object} [existing]
 * @returns {object}
 */
export function buildDecisionRecord(input, existing = null) {
  const nowIso = new Date().toISOString();
  const id = String(input.id || existing?.id || generateDecisionId()).trim().toUpperCase();
  const title = String(input.title ?? existing?.title ?? '').trim();
  if (!title) {
    throw new Error('Decision title is required.');
  }

  const defaultReviewDate = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  const reviewDate = String(input.reviewDate ?? existing?.reviewDate ?? defaultReviewDate).trim();
  if (parseIsoDateUtc(reviewDate) === null) {
    throw new Error(`Invalid reviewDate "${reviewDate}". Expected YYYY-MM-DD.`);
  }

  const statusInput = input.status || existing?.status || DECISION_STATUSES.FRESH;
  const validStatus = Object.values(DECISION_STATUSES).includes(statusInput)
    ? statusInput
    : DECISION_STATUSES.FRESH;

  return {
    id,
    title,
    summary: String(input.summary ?? existing?.summary ?? '').trim(),
    ownerName: String(input.ownerName ?? existing?.ownerName ?? 'Unassigned').trim(),
    ownerTeam: String(input.ownerTeam ?? existing?.ownerTeam ?? 'Cross-Functional').trim(),
    ownerAccountId: input.ownerAccountId ?? existing?.ownerAccountId ?? null,
    alternatives: normalizeStringList(input.alternatives ?? existing?.alternatives),
    assumptions: normalizeStringList(input.assumptions ?? existing?.assumptions),
    reviewDate,
    linkedIssueKeys: normalizeIssueKeys(input.linkedIssueKeys ?? existing?.linkedIssueKeys),
    baselineIssueStates: input.baselineIssueStates ?? existing?.baselineIssueStates ?? {},
    confluencePageId: input.confluencePageId ?? existing?.confluencePageId ?? null,
    confluencePageTitle: input.confluencePageTitle ?? existing?.confluencePageTitle ?? null,
    spaceKey: input.spaceKey ?? existing?.spaceKey ?? null,
    macroId: input.macroId ?? existing?.macroId ?? null,
    status: validStatus,
    stalenessReasons: Array.isArray(input.stalenessReasons)
      ? input.stalenessReasons
      : (existing?.stalenessReasons ?? []),
    lastReviewedAt: input.lastReviewedAt ?? existing?.lastReviewedAt ?? nowIso,
    lastScannedAt: input.lastScannedAt ?? existing?.lastScannedAt ?? nowIso,
    reviewNotes: input.reviewNotes ?? existing?.reviewNotes ?? '',
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
}

function generateDecisionId() {
  const rand = Math.floor(100 + Math.random() * 900);
  return `DEC-${rand}`;
}

/**
 * Deterministically evaluate staleness of a decision given reference date and live Jira states.
 * @param {object} decision
 * @param {object} [options]
 * @param {string} [options.referenceDate] YYYY-MM-DD
 * @param {Record<string, {statusName: string, statusCategoryKey?: string, summary?: string}>} [options.liveIssues]
 * @returns {{status: string, reasons: string[], changed: boolean}}
 */
export function evaluateDecisionStaleness(decision, options = {}) {
  if (decision.status === DECISION_STATUSES.SUPERSEDED) {
    return {
      status: DECISION_STATUSES.SUPERSEDED,
      reasons: decision.stalenessReasons || [],
      changed: false,
    };
  }

  const reasons = [];
  let isStale = false;
  let needsReview = false;

  const remainingDays = daysUntilDate(decision.reviewDate, options.referenceDate);
  if (remainingDays !== null) {
    if (remainingDays < 0) {
      isStale = true;
      reasons.push(`Review date ${decision.reviewDate} passed (${Math.abs(remainingDays)} day(s) overdue).`);
    } else if (remainingDays <= 14) {
      needsReview = true;
      reasons.push(`Review due in ${remainingDays} day(s) on ${decision.reviewDate}.`);
    }
  }

  const liveIssues = options.liveIssues || {};
  const baseline = decision.baselineIssueStates || {};

  for (const key of decision.linkedIssueKeys || []) {
    const live = liveIssues[key];
    if (!live) continue;

    const liveStatus = String(live.statusName || '').trim();
    const prevStatus = baseline[key] ? String(baseline[key]).trim() : null;
    const categoryKey = String(live.statusCategoryKey || '').toLowerCase();

    if (prevStatus && liveStatus && prevStatus.toLowerCase() !== liveStatus.toLowerCase()) {
      isStale = true;
      reasons.push(`Linked Jira ${key} changed status from "${prevStatus}" to "${liveStatus}".`);
    } else if (!prevStatus && TERMINAL_DRIFT_CATEGORIES.has(categoryKey) && /block|cancel|declin|reject|done/i.test(liveStatus)) {
      isStale = true;
      reasons.push(`Linked Jira ${key} is in "${liveStatus}" state; verify decision assumptions.`);
    }
  }

  let nextStatus = DECISION_STATUSES.FRESH;
  if (isStale) {
    nextStatus = DECISION_STATUSES.STALE;
  } else if (needsReview) {
    nextStatus = DECISION_STATUSES.NEEDS_REVIEW;
  }

  const prevReasons = JSON.stringify(decision.stalenessReasons || []);
  const nextReasons = JSON.stringify(reasons);
  const changed = decision.status !== nextStatus || prevReasons !== nextReasons;

  return { status: nextStatus, reasons, changed };
}

/**
 * Filter decisions by keyword query, linked Jira issue key, and/or freshness status.
 * @param {object[]} decisions
 * @param {object} [filters]
 * @returns {object[]}
 */
export function filterDecisions(decisions, filters = {}) {
  const q = String(filters.query || '').trim().toLowerCase();
  const issueKey = String(filters.issueKey || '').trim().toUpperCase();
  const status = String(filters.status || '').trim().toUpperCase();

  return decisions.filter((d) => {
    if (status && status !== 'ALL' && d.status !== status) return false;
    if (issueKey && !(d.linkedIssueKeys || []).includes(issueKey)) return false;
    if (q) {
      const haystack = [
        d.id,
        d.title,
        d.summary,
        d.ownerName,
        d.ownerTeam,
        ...(d.alternatives || []),
        ...(d.assumptions || []),
        ...(d.linkedIssueKeys || []),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Build synthetic cross-functional demo decisions (100% synthetic data).
 * @param {object} [context]
 * @returns {object[]}
 */
export function createDemoDecisions(context = {}) {
  const today = new Date();
  const plusDays = (n) => new Date(today.getTime() + n * 86400000).toISOString().slice(0, 10);
  const spaceKey = context.spaceKey || 'OPS';
  const pageId = context.pageId || null;
  const issueKeyPrimary = context.primaryIssueKey || 'BIZ-1';
  const issueKeySecondary = context.secondaryIssueKey || 'BIZ-2';

  return [
    buildDecisionRecord({
      id: 'DEC-101',
      title: 'Select Vendor B (Northwind Cloud) for RevOps Billing Sync',
      summary:
        'Chose Vendor B over Vendor A and custom ETL because Vendor B includes SOC2 Type II attestation, native webhook retries, and fixed annual pricing under $48k.',
      ownerName: 'Maya Chen (Finance Ops)',
      ownerTeam: 'Finance & RevOps',
      ownerAccountId: context.ownerAccountId || null,
      alternatives: ['Vendor A (higher per-seat cost)', 'In-house Python ETL (6-week eng delay)'],
      assumptions: [
        'Annual billing volume stays under 250k invoices/year',
        'Security review on linked Jira epic remains approved',
      ],
      reviewDate: plusDays(45),
      linkedIssueKeys: normalizeIssueKeys([issueKeyPrimary, issueKeySecondary]),
      baselineIssueStates: {
        [issueKeyPrimary]: context.primaryIssueStatus || 'To Do',
      },
      confluencePageId: pageId,
      confluencePageTitle: 'RevOps Vendor Selection & Procurement Record',
      spaceKey,
      status: DECISION_STATUSES.FRESH,
      stalenessReasons: [],
    }),
    buildDecisionRecord({
      id: 'DEC-102',
      title: 'Q4 Enterprise Discount Cap at 18% Without CFO Sign-off',
      summary:
        'Standardized sales-ops quote desk guardrail: AEs may approve up to 18% multi-year discount; anything above requires CFO + Deal Desk escalation.',
      ownerName: 'Jordan Patel (Sales Ops)',
      ownerTeam: 'Sales Ops & Legal',
      ownerAccountId: context.ownerAccountId || null,
      alternatives: ['Flat 10% cap (slowed enterprise deals)', 'Uncapped VP discretion (margin erosion)'],
      assumptions: ['Gross margin floor remains >= 74%', 'Standard MSA Net-30 payment terms'],
      reviewDate: plusDays(-9),
      linkedIssueKeys: normalizeIssueKeys([issueKeyPrimary]),
      baselineIssueStates: {},
      confluencePageId: pageId,
      confluencePageTitle: 'Commercial Deal Desk Guardrails',
      spaceKey,
      status: DECISION_STATUSES.STALE,
      stalenessReasons: [
        `Review date ${plusDays(-9)} passed (9 day(s) overdue).`,
        'Quarterly margin assumptions require Deal Desk re-certification.',
      ],
    }),
    buildDecisionRecord({
      id: 'DEC-103',
      title: 'EU Customer Telemetry Residency in Frankfurt Region',
      summary:
        'All EU enterprise workspaces default to eu-central-1 storage with zero cross-region analytics replication unless DPA addendum is signed.',
      ownerName: 'Elena Novak (Legal & Privacy)',
      ownerTeam: 'Legal & Security',
      ownerAccountId: context.ownerAccountId || null,
      alternatives: ['US-East single region with SCCs', 'Per-tenant self-hosted containers'],
      assumptions: ['Subprocessor list updated in Trust Center', 'Frankfurt cluster latency < 120ms'],
      reviewDate: plusDays(10),
      linkedIssueKeys: normalizeIssueKeys([issueKeySecondary]),
      baselineIssueStates: {},
      confluencePageId: pageId,
      confluencePageTitle: 'EU Data Residency Governance Record',
      spaceKey,
      status: DECISION_STATUSES.NEEDS_REVIEW,
      stalenessReasons: [`Review due in 10 day(s) on ${plusDays(10)}.`],
    }),
  ];
}
