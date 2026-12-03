// Pure Strava helpers (no network, no storage) – unit tested.

export const SYNC_MIN_INTERVAL_MS = 10 * 60 * 1000;
export const REFETCH_DAYS = 7;
export const REFRESH_MARGIN_S = 5 * 60;

/** "200,2000" → [200, 2000] */
const pair = (v) => (v ? String(v).split(',').map((x) => Number(x.trim())) : null);

/** Parse Strava rate-limit headers (overall and read limits; 15-minute and daily windows). */
export function parseRateLimit(headers) {
  const get = (k) => (typeof headers.get === 'function' ? headers.get(k) : headers[k]);
  const limit = pair(get('X-RateLimit-Limit'));
  const usage = pair(get('X-RateLimit-Usage'));
  const readLimit = pair(get('X-ReadRateLimit-Limit'));
  const readUsage = pair(get('X-ReadRateLimit-Usage'));
  if (!limit && !readLimit) return null;
  return { limit, usage, readLimit, readUsage };
}

/** Start of the next 15-minute window (Strava windows reset at :00, :15, :30, :45 UTC). */
export function nextQuarterHour(now = Date.now()) {
  const q = 15 * 60 * 1000;
  return Math.floor(now / q) * q + q;
}
export function nextUtcMidnight(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

/** Close to a limit? Then pause until the window resets (the limits are shared by all players). */
export function rateLimitPauseUntil(rl, now = Date.now(), threshold = 0.9) {
  if (!rl) return null;
  const check = (limit, usage) => {
    if (!limit || !usage) return null;
    if (usage[1] >= limit[1] * threshold) return nextUtcMidnight(now);
    if (usage[0] >= limit[0] * threshold) return nextQuarterHour(now);
    return null;
  };
  const a = check(rl.limit, rl.usage);
  const b = check(rl.readLimit, rl.readUsage);
  return a && b ? Math.max(a, b) : a ?? b;
}

/**
 * May we sync now? Only on app open or "Sync", at most once per 10 minutes,
 * and never while paused for rate limits.
 */
export function canSync({ lastSyncAt, pausedUntil }, now = Date.now()) {
  if (pausedUntil && now < pausedUntil) return { ok: false, reason: 'rate-limited', until: pausedUntil };
  if (lastSyncAt && now - lastSyncAt < SYNC_MIN_INTERVAL_MS) return { ok: false, reason: 'throttled', until: lastSyncAt + SYNC_MIN_INTERVAL_MS };
  return { ok: true };
}

/**
 * The window to fetch: everything since the journey start on the first import,
 * afterwards everything since the last sync minus 7 days (to catch edits and deletions).
 * Returns unix seconds for Strava's `after` parameter.
 */
export function syncAfter({ startDate, lastSyncAt }) {
  const start = startDate ? Date.parse(`${startDate}T00:00:00Z`) - 14 * 3600 * 1000 : 0; // earliest local midnight on Earth
  if (!lastSyncAt) return Math.floor(start / 1000);
  const refetch = lastSyncAt - REFETCH_DAYS * 86400 * 1000;
  return Math.floor(Math.max(start, refetch) / 1000);
}

/**
 * Merge freshly fetched activities into the stored ones.
 * Every stored Strava activity that started inside the fetched window but is
 * missing from the response was deleted on Strava.
 */
export function mergeActivities(stored, fetched, afterUnix) {
  const fromMs = afterUnix * 1000;
  const byId = new Map(stored.filter((a) => !a.demo).map((a) => [a.id, a]));
  const seen = new Set();
  const upserts = [];
  let added = 0;
  let updated = 0;
  const newIds = [];
  for (const a of fetched) {
    seen.add(a.id);
    const old = byId.get(a.id);
    if (!old) {
      added++;
      newIds.push(a.id);
    }
    else if (!sameActivity(old, a)) updated++;
    else continue;
    upserts.push(a);
  }
  const deletes = [];
  for (const a of byId.values()) {
    if (!seen.has(a.id) && Date.parse(a.start_date) >= fromMs) deletes.push(a.id);
  }
  return { upserts, deletes, added, updated, deleted: deletes.length, newIds };
}

const sameActivity = (a, b) =>
  a.sport_type === b.sport_type && a.distance === b.distance && a.start_date === b.start_date &&
  a.start_date_local === b.start_date_local && a.moving_time === b.moving_time && a.total_elevation_gain === b.total_elevation_gain;

/** Strava summary activity → the minimal fields we keep. */
export function fromStrava(a) {
  return {
    id: a.id,
    sport_type: a.sport_type || a.type,
    start_date: a.start_date,
    start_date_local: a.start_date_local,
    distance: a.distance,
    moving_time: a.moving_time,
    total_elevation_gain: a.total_elevation_gain,
  };
}

export const tokenNeedsRefresh = (tokens, nowS = Date.now() / 1000) => !tokens?.expires_at || tokens.expires_at - nowS < REFRESH_MARGIN_S;

/** Validate the OAuth redirect: state must match; scope must include activity reading. */
export function parseRedirect(search, expectedState) {
  const q = new URLSearchParams(search);
  if (!q.has('code') && !q.has('error')) return null;
  if (!expectedState || q.get('state') !== expectedState) return { error: 'state-mismatch' };
  if (q.get('error')) return { error: q.get('error') === 'access_denied' ? 'denied' : 'oauth-error' };
  const scope = (q.get('scope') || '').split(/[ ,]+/);
  if (!scope.includes('activity:read_all') && !scope.includes('activity:read')) return { error: 'scope-missing' };
  return { code: q.get('code'), scope: scope.join(',') };
}
