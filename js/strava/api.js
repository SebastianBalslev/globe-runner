// Strava REST API, called directly from the player's browser.
// The token is ALWAYS sent in the Authorization header.
import { CONFIG } from '../config.js';
import { getAccessToken, revoked } from './auth.js';
import { parseRateLimit, rateLimitPauseUntil, nextQuarterHour } from './logic.js';
import { StravaError } from './errors.js';
import * as db from '../storage/db.js';

export async function stravaGet(path, params = {}) {
  const token = await getAccessToken();
  const url = `${CONFIG.strava.apiBase}${path}?${new URLSearchParams(params)}`;
  let res;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  } catch {
    throw new StravaError(navigator.onLine === false ? 'offline' : 'strava-down');
  }
  const rl = parseRateLimit(res.headers);
  if (rl) {
    await db.setMeta('rateLimit', { ...rl, at: Date.now() });
    const pause = rateLimitPauseUntil(rl);
    if (pause) await db.setMeta('pausedUntil', pause);
  }
  if (res.status === 401) {
    await revoked();
    throw new StravaError('auth');
  }
  if (res.status === 429) {
    const until = rateLimitPauseUntil(rl, Date.now(), 1) ?? nextQuarterHour();
    await db.setMeta('pausedUntil', until);
    throw new StravaError('rate-limited', '429', { until });
  }
  if (res.status >= 500) throw new StravaError('strava-down', String(res.status));
  if (!res.ok) throw new StravaError('strava-down', String(res.status));
  return res.json();
}

/** All activities after `afterUnix`, 200 per page. */
export async function listActivities(afterUnix, { maxPages = 25 } = {}) {
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const batch = await stravaGet('/athlete/activities', { after: afterUnix, per_page: 200, page });
    out.push(...batch);
    if (batch.length < 200) break;
  }
  return out;
}
