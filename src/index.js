import Resolver from '@forge/resolver';
import { resolverDefinitions } from './resolvers/uiResolvers.js';
import { dispatchRovoAction } from './rovo/actions.js';
import { auditDecisionsStaleness, enqueueStalenessScan } from './services/stalenessService.js';

export const resolverHandler = resolverDefinitions;

/**
 * Rovo Agent & Rovo MCP action handler entrypoint.
 */
export async function actionHandler(payload, context) {
  return dispatchRovoAction(payload, context);
}

/**
 * Hourly scheduledTrigger handler: enqueues background audit via Forge Queue.
 */
export async function scheduledStalenessHandler() {
  const queued = await enqueueStalenessScan({
    runLiveScan: true,
    actor: 'scheduled-trigger',
  });
  return { ok: true, ...queued };
}

/**
 * Forge Queue consumer handler: runs async staleness audit (up to 900s timeout).
 */
const queueResolver = new Resolver();
queueResolver.define('processStalenessAudit', async ({ payload }) => {
  const result = await auditDecisionsStaleness({
    decisionId: payload?.decisionId || null,
    runLiveScan: payload?.runLiveScan !== false,
    useAppAuth: true,
    actor: payload?.actor || 'queue-consumer',
  });
  return { ok: true, scanned: result.scanned, updated: result.updated };
});

export const queueConsumerHandler = queueResolver.getDefinitions();
