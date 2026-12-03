import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRateLimit, rateLimitPauseUntil, canSync, syncAfter, mergeActivities, fromStrava, tokenNeedsRefresh, parseRedirect, nextQuarterHour } from '../js/strava/logic.js';

const T = Date.parse('2027-03-01T10:07:00Z');

test('rate limit headers are parsed (overall and read)', () => {
  const h = new Headers({ 'X-RateLimit-Limit': '200,2000', 'X-RateLimit-Usage': '12,340', 'X-ReadRateLimit-Limit': '100,1000', 'X-ReadRateLimit-Usage': '5,90' });
  assert.deepEqual(parseRateLimit(h), { limit: [200, 2000], usage: [12, 340], readLimit: [100, 1000], readUsage: [5, 90] });
  assert.equal(parseRateLimit(new Headers()), null);
});

test('close to the 15-minute or daily limit pauses syncing until the window resets', () => {
  assert.equal(rateLimitPauseUntil({ limit: [200, 2000], usage: [10, 100] }, T), null);
  assert.equal(rateLimitPauseUntil({ readLimit: [100, 1000], readUsage: [95, 100] }, T), Date.parse('2027-03-01T10:15:00Z'));
  assert.equal(rateLimitPauseUntil({ limit: [200, 2000], usage: [10, 1990] }, T), Date.parse('2027-03-02T00:00:00Z'));
  assert.equal(nextQuarterHour(Date.parse('2027-03-01T10:45:00Z')), Date.parse('2027-03-01T11:00:00Z'));
});

test('sync at most once per 10 minutes', () => {
  assert.deepEqual(canSync({}, T), { ok: true });
  assert.equal(canSync({ lastSyncAt: T - 5 * 60000 }, T).reason, 'throttled');
  assert.equal(canSync({ lastSyncAt: T - 11 * 60000 }, T).ok, true);
  assert.equal(canSync({ lastSyncAt: T - 60 * 60000, pausedUntil: T + 1000 }, T).reason, 'rate-limited');
});

test('first import is limited to the start date; later syncs re-fetch the last 7 days', () => {
  const first = syncAfter({ startDate: '2027-02-01' });
  assert.ok(first * 1000 <= Date.parse('2027-02-01T00:00:00Z') && first * 1000 > Date.parse('2027-01-31T00:00:00Z'));
  assert.equal(syncAfter({ startDate: '2027-02-01', lastSyncAt: T }) * 1000, T - 7 * 86400000);
  // never before the start date
  assert.equal(syncAfter({ startDate: '2027-02-28', lastSyncAt: T }), first + 27 * 86400);
});

test('merge: new, edited and deleted activities; demo data untouched; old data outside the window kept', () => {
  const a = (id, day, km, extra = {}) => ({ id, sport_type: 'Run', start_date: `2027-02-${String(day).padStart(2, '0')}T08:00:00Z`, start_date_local: `2027-02-${String(day).padStart(2, '0')}T09:00:00Z`, distance: km * 1000, moving_time: 1, total_elevation_gain: 0, ...extra });
  const stored = [a(1, 1, 5), a(2, 25, 10), a(3, 26, 8), a(9, 26, 3, { demo: true })];
  const fetched = [a(2, 25, 12), a(4, 27, 6)]; // 2 edited, 3 deleted, 4 new
  const after = Date.parse('2027-02-20T00:00:00Z') / 1000;
  const m = mergeActivities(stored, fetched, after);
  assert.deepEqual(m.upserts.map((x) => x.id), [2, 4]);
  assert.deepEqual(m.deletes, [3]);
  assert.equal(m.added, 1); assert.equal(m.updated, 1); assert.equal(m.deleted, 1);
  // unchanged activity is not rewritten
  assert.equal(mergeActivities([a(5, 25, 1)], [a(5, 25, 1)], after).upserts.length, 0);
});

test('fromStrava keeps only the minimal fields (no name, no map, no heart rate)', () => {
  const s = { id: 1, name: 'Morning Run', type: 'Run', sport_type: 'TrailRun', start_date: 'x', start_date_local: 'y', distance: 5000, moving_time: 1500, total_elevation_gain: 40, map: { summary_polyline: 'abc' }, average_heartrate: 150 };
  assert.deepEqual(Object.keys(fromStrava(s)).sort(), ['distance', 'id', 'moving_time', 'sport_type', 'start_date', 'start_date_local', 'total_elevation_gain']);
  assert.equal(fromStrava({ ...s, sport_type: undefined }).sport_type, 'Run');
});

test('token refresh when less than 5 minutes are left', () => {
  assert.equal(tokenNeedsRefresh({ expires_at: 1000 + 299 }, 1000), true);
  assert.equal(tokenNeedsRefresh({ expires_at: 1000 + 3600 }, 1000), false);
  assert.equal(tokenNeedsRefresh(null), true);
});

test('OAuth redirect: state is validated, denial and missing scope are handled', () => {
  assert.equal(parseRedirect('?foo=1', 's'), null);
  assert.deepEqual(parseRedirect('?state=s&code=c&scope=read,activity:read_all', 's'), { code: 'c', scope: 'read,activity:read_all' });
  assert.equal(parseRedirect('?state=x&code=c&scope=read,activity:read_all', 's').error, 'state-mismatch');
  assert.equal(parseRedirect('?state=s&error=access_denied', 's').error, 'denied');
  assert.equal(parseRedirect('?state=s&code=c&scope=read', 's').error, 'scope-missing');
});
