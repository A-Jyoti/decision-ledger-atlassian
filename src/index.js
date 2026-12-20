import { resolverDefinitions } from './resolvers/uiResolvers.js';
import { dispatchRovoAction } from './rovo/actions.js';
import { auditDecisionsStaleness } from './services/stalenessService.js';

export const resolverHandler = resolverDefinitions;

/**
 * Rovo Agent & Rovo MCP action handler entrypoint.
 */
export async function actionHandler(payload, context) {
  return dispatchRovoAction(payload, context);
}

/**
 * Hourly scheduledTrigger handler: runs staleness audit directly (up to 900s trigger budget).
 */
export async function scheduledStalenessHandler() {
  const result = await auditDecisionsStaleness({
    runLiveScan: true,
    useAppAuth: true,
    actor: 'scheduled-trigger',
  });
  return { ok: true, scanned: result.scanned, updated: result.updated };
}

/**
 * Forge Queue consumer handler (@forge/events v2/v3 function signature).
 */
export async function queueConsumerHandler(event) {
  const payload = event?.body || {};
  const result = await auditDecisionsStaleness({
    decisionId: payload?.decisionId || null,
    runLiveScan: payload?.runLiveScan !== false,
    useAppAuth: true,
    actor: payload?.actor || 'queue-consumer',
  });
  return { ok: true, scanned: result.scanned, updated: result.updated };
}
