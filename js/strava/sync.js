// Incremental sync: only on app open or "Sync", at most once per 10 minutes.
import * as db from '../storage/db.js';
import { listActivities } from './api.js';
import { canSync, syncAfter, mergeActivities, fromStrava } from './logic.js';
import { StravaError } from './errors.js';

/**
 * @returns {Promise<{status:'synced', added, updated, deleted, newIds} | {status:'skipped', reason, until}>}
 * @throws {StravaError}
 */
export async function sync(journey, { now = Date.now() } = {}) {
  const lastSyncAt = await db.getMeta('lastSyncAt');
  const pausedUntil = await db.getMeta('pausedUntil');
  const gate = canSync({ lastSyncAt, pausedUntil }, now);
  if (!gate.ok) return { status: 'skipped', reason: gate.reason, until: gate.until };
  if (navigator.onLine === false) throw new StravaError('offline');

  const after = syncAfter({ startDate: journey.settings.startDate, lastSyncAt });
  const fetched = (await listActivities(after)).map(fromStrava);
  const stored = await db.getAllActivities();
  const m = mergeActivities(stored, fetched, after);
  if (m.upserts.length) await db.putActivities(m.upserts);
  if (m.deletes.length) await db.deleteActivities(m.deletes);
  await db.setMeta('lastSyncAt', now);
  return { status: 'synced', added: m.added, updated: m.updated, deleted: m.deleted, newIds: m.newIds };
}
