// Strava OAuth 2.0 (authorization code flow). Token exchange and refresh go
// through our Worker, which holds the client secret.
import { CONFIG } from '../config.js';
import * as db from '../storage/db.js';
import { parseRedirect, tokenNeedsRefresh } from './logic.js';
import { StravaError } from './errors.js';

const redirectUri = () => `${location.origin}${location.pathname}`;

export const isConfigured = () => !!(CONFIG.strava.clientId && CONFIG.workerUrl);

/** Send the player to Strava's consent page. */
export async function startAuth() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const state = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  await db.setMeta('oauthState', state);
  const q = new URLSearchParams({
    client_id: CONFIG.strava.clientId,
    redirect_uri: redirectUri(),
    response_type: 'code',
    approval_prompt: 'auto',
    scope: CONFIG.strava.scope,
    state,
  });
  location.assign(`${CONFIG.strava.authorizeUrl}?${q}`);
}

/**
 * If the page was opened by Strava's redirect, finish the login.
 * @returns {Promise<null | {ok:true} | {error:string}>}
 */
export async function handleRedirect() {
  const expected = await db.getMeta('oauthState');
  const result = parseRedirect(location.search, expected);
  if (!result) return null;
  history.replaceState(null, '', redirectUri() + location.hash); // remove code from the address bar
  await db.deleteMeta('oauthState');
  if (result.error) return result;
  try {
    const tokens = await worker('/exchange', { code: result.code });
    await db.setMeta('stravaTokens', { ...tokens, scope: result.scope });
    await db.deleteMeta('needsReconnect');
    return { ok: true };
  } catch (e) {
    return { error: e.kind === 'offline' ? 'offline' : 'exchange-failed' };
  }
}

export async function isConnected() {
  return !!(await db.getMeta('stravaTokens'));
}

/** A valid access token, refreshed via the Worker when < 5 minutes are left. */
export async function getAccessToken() {
  const tokens = await db.getMeta('stravaTokens');
  if (!tokens) throw new StravaError('not-connected');
  if (!tokenNeedsRefresh(tokens)) return tokens.access_token;
  try {
    const fresh = await worker('/refresh', { refresh_token: tokens.refresh_token });
    // Strava may rotate the refresh token – always keep the latest
    await db.setMeta('stravaTokens', { ...tokens, ...fresh });
    return fresh.access_token;
  } catch (e) {
    if (e.kind === 'auth') await revoked();
    throw e;
  }
}

/**
 * Access was removed (on Strava, or a refresh was refused): delete local Strava
 * data, as Strava's terms require, and ask the player to reconnect.
 */
export async function revoked() {
  await deleteLocalStravaData();
  await db.setMeta('needsReconnect', true);
}

/** "Disconnect Strava": revoke via the Worker, then delete all local Strava data. */
export async function disconnect() {
  const tokens = await db.getMeta('stravaTokens');
  if (tokens?.access_token) {
    try {
      await worker('/deauthorize', { access_token: tokens.access_token });
    } catch {
      /* still delete locally; the player can also revoke on strava.com */
    }
  }
  await deleteLocalStravaData();
  await db.deleteMeta('needsReconnect');
}

async function deleteLocalStravaData() {
  const acts = await db.getAllActivities();
  await db.deleteActivities(acts.filter((a) => !a.demo).map((a) => a.id));
  for (const k of ['stravaTokens', 'lastSyncAt', 'rateLimit', 'pausedUntil']) await db.deleteMeta(k);
}

async function worker(path, body) {
  let res;
  try {
    res = await fetch(`${CONFIG.workerUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new StravaError(navigator.onLine === false ? 'offline' : 'strava-down');
  }
  if (res.status === 401) throw new StravaError('auth');
  if (!res.ok) throw new StravaError('strava-down', `worker ${res.status}`);
  return res.json();
}
