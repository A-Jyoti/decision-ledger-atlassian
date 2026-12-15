import { kvs } from '@forge/kvs';
import { buildDecisionRecord, createDemoDecisions } from '../domain/decisionModel.js';

const INDEX_KEY = 'decisions:index';
const AUDIT_KEY = 'decisions:auditLog';
const MAX_AUDIT_EVENTS = 80;

function decisionKey(id) {
  return `decision:${String(id).trim().toUpperCase()}`;
}

function macroLinkKey(macroId) {
  return `macro:${String(macroId).trim()}`;
}

async function readIndex() {
  const idx = await kvs.get(INDEX_KEY);
  return Array.isArray(idx) ? idx : [];
}

async function writeIndex(ids) {
  const unique = [...new Set(ids.map((id) => String(id).trim().toUpperCase()).filter(Boolean))];
  await kvs.set(INDEX_KEY, unique);
  return unique;
}

/**
 * Retrieve all stored decision records sorted by updatedAt descending.
 * @returns {Promise<object[]>}
 */
export async function listAllDecisions() {
  const ids = await readIndex();
  if (ids.length === 0) return [];
  const records = await Promise.all(ids.map((id) => kvs.get(decisionKey(id))));
  return records
    .filter(Boolean)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

/**
 * Retrieve a single decision by ID.
 * @param {string} id
 * @returns {Promise<object|null>}
 */
export async function getDecisionById(id) {
  if (!id) return null;
  return (await kvs.get(decisionKey(id))) || null;
}

/**
 * Retrieve decision linked to a Confluence macro instance ID.
 * @param {string} macroId
 * @returns {Promise<object|null>}
 */
export async function getDecisionByMacroId(macroId) {
  if (!macroId) return null;
  const decisionId = await kvs.get(macroLinkKey(macroId));
  if (!decisionId) return null;
  return getDecisionById(decisionId);
}

/**
 * Save or update a decision record and maintain lookup indexes.
 * @param {object} input
 * @returns {Promise<object>}
 */
export async function upsertDecision(input) {
  const existing = input.id ? await getDecisionById(input.id) : null;
  const record = buildDecisionRecord(input, existing);
  await kvs.set(decisionKey(record.id), record);

  const ids = await readIndex();
  if (!ids.includes(record.id)) {
    await writeIndex([...ids, record.id]);
  }
  if (record.macroId) {
    await kvs.set(macroLinkKey(record.macroId), record.id);
  }
  return record;
}

/**
 * Append a structured audit log entry (capped at MAX_AUDIT_EVENTS).
 * @param {object} event
 * @returns {Promise<object[]>}
 */
export async function appendAuditEvent(event) {
  const current = (await kvs.get(AUDIT_KEY)) || [];
  const entry = {
    timestamp: new Date().toISOString(),
    actor: event.actor || 'system',
    type: event.type || 'INFO',
    decisionId: event.decisionId || null,
    message: event.message || '',
  };
  const next = [entry, ...(Array.isArray(current) ? current : [])].slice(0, MAX_AUDIT_EVENTS);
  await kvs.set(AUDIT_KEY, next);
  return next;
}

/**
 * Fetch recent audit log events.
 * @returns {Promise<object[]>}
 */
export async function getAuditEvents() {
  const current = await kvs.get(AUDIT_KEY);
  return Array.isArray(current) ? current : [];
}

/**
 * Seed realistic synthetic demo decisions and record an audit event.
 * @param {object} [context]
 * @returns {Promise<object[]>}
 */
export async function seedDemoDecisions(context = {}) {
  const demos = createDemoDecisions(context);
  const saved = [];
  for (const demo of demos) {
    const rec = await upsertDecision(demo);
    saved.push(rec);
  }
  await appendAuditEvent({
    actor: context.actor || 'demo-seeder',
    type: 'DEMO_SEEDED',
    message: `Seeded ${saved.length} cross-functional demo decisions (${saved.map((d) => d.id).join(', ')}).`,
  });
  return listAllDecisions();
}
