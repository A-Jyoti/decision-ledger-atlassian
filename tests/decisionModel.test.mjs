import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDecisionRecord,
  createDemoDecisions,
  DECISION_STATUSES,
  daysUntilDate,
  evaluateDecisionStaleness,
  filterDecisions,
  normalizeIssueKeys,
  normalizeStringList,
} from '../src/domain/decisionModel.js';

test('normalizeStringList deduplicates and trims comma-separated inputs', () => {
  assert.deepEqual(normalizeStringList(' Vendor A , Vendor B, Vendor A , '), [
    'Vendor A',
    'Vendor B',
  ]);
  assert.deepEqual(normalizeIssueKeys('biz-1, BIZ-2, biz-1'), ['BIZ-1', 'BIZ-2']);
});

test('buildDecisionRecord validates required fields and normalizes schema', () => {
  assert.throws(() => buildDecisionRecord({ title: '  ' }), /title is required/i);
  assert.throws(
    () => buildDecisionRecord({ title: 'Valid', reviewDate: 'not-a-date' }),
    /Invalid reviewDate/i
  );

  const rec = buildDecisionRecord({
    id: 'dec-77',
    title: 'Use Vendor B',
    ownerName: 'Maya Chen',
    alternatives: 'Vendor A, Custom Build',
    assumptions: 'SOC2 stays active',
    reviewDate: '2027-03-01',
    linkedIssueKeys: 'biz-10, ops-2',
  });

  assert.equal(rec.id, 'DEC-77');
  assert.equal(rec.status, DECISION_STATUSES.FRESH);
  assert.deepEqual(rec.alternatives, ['Vendor A', 'Custom Build']);
  assert.deepEqual(rec.linkedIssueKeys, ['BIZ-10', 'OPS-2']);
});

test('evaluateDecisionStaleness detects overdue review dates and near-term reviews', () => {
  const decision = buildDecisionRecord({
    id: 'DEC-1',
    title: 'Pricing guardrail',
    reviewDate: '2026-12-10',
    linkedIssueKeys: 'BIZ-1',
    baselineIssueStates: { 'BIZ-1': 'In Progress' },
  });

  const overdue = evaluateDecisionStaleness(decision, {
    referenceDate: '2026-12-16',
    liveIssues: { 'BIZ-1': { statusName: 'In Progress', statusCategoryKey: 'indeterminate' } },
  });
  assert.equal(overdue.status, DECISION_STATUSES.STALE);
  assert.match(overdue.reasons[0], /6 day\(s\) overdue/);

  const soon = evaluateDecisionStaleness(
    { ...decision, reviewDate: '2026-12-24' },
    { referenceDate: '2026-12-16', liveIssues: { 'BIZ-1': { statusName: 'In Progress' } } }
  );
  assert.equal(soon.status, DECISION_STATUSES.NEEDS_REVIEW);
  assert.equal(daysUntilDate('2026-12-24', '2026-12-16'), 8);
});

test('evaluateDecisionStaleness detects linked Jira issue state drift', () => {
  const decision = buildDecisionRecord({
    id: 'DEC-2',
    title: 'Vendor B Rollout',
    reviewDate: '2027-06-01',
    linkedIssueKeys: 'BIZ-1',
    baselineIssueStates: { 'BIZ-1': 'To Do' },
  });

  const drifted = evaluateDecisionStaleness(decision, {
    referenceDate: '2026-12-16',
    liveIssues: { 'BIZ-1': { statusName: 'Blocked', statusCategoryKey: 'indeterminate' } },
  });
  assert.equal(drifted.status, DECISION_STATUSES.STALE);
  assert.match(drifted.reasons[0], /BIZ-1 changed status from "To Do" to "Blocked"/);
});

test('evaluateDecisionStaleness preserves SUPERSEDED state', () => {
  const decision = buildDecisionRecord({
    id: 'DEC-3',
    title: 'Old Policy',
    reviewDate: '2025-01-01',
    status: DECISION_STATUSES.SUPERSEDED,
  });

  const res = evaluateDecisionStaleness(decision, { referenceDate: '2026-12-16' });
  assert.equal(res.status, DECISION_STATUSES.SUPERSEDED);
  assert.equal(res.changed, false);
});

test('filterDecisions & createDemoDecisions return expected synthetic dataset', () => {
  const demos = createDemoDecisions({ primaryIssueKey: 'OPS-5', secondaryIssueKey: 'OPS-9' });
  assert.equal(demos.length, 3);
  assert.equal(filterDecisions(demos, { query: 'vendor b' }).length, 1);
  assert.equal(filterDecisions(demos, { issueKey: 'ops-5' }).length, 2);
  assert.equal(filterDecisions(demos, { status: 'STALE' }).length, 1);
});
