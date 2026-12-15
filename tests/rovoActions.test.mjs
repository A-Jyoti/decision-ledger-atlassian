import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchRovoAction } from '../src/rovo/actions.js';

test('dispatchRovoAction rejects unknown module keys clearly', async () => {
  const res = await dispatchRovoAction({ context: { moduleKey: 'non-existent-tool' } }, {});
  assert.equal(res.ok, false);
  assert.match(res.error, /Unknown action key/);
});

test('dispatchRovoAction validates required inputs for record-decision and mark-decision-reviewed', async () => {
  const recRes = await dispatchRovoAction(
    { context: { moduleKey: 'app-id--record-decision' } },
    {}
  );
  assert.equal(recRes.ok, false);
  assert.match(recRes.error, /Missing required input: title/);

  const revRes = await dispatchRovoAction(
    {},
    { extension: { moduleKey: 'mark-decision-reviewed' } }
  );
  assert.equal(revRes.ok, false);
  assert.match(revRes.error, /Missing required input: decisionId/);
});
