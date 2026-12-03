import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';

const env = { STRAVA_CLIENT_ID: '123', STRAVA_CLIENT_SECRET: 'sekret', ALLOWED_ORIGIN: 'https://game.example', WEBHOOK_VERIFY_TOKEN: 'vt', STRAVA_BASE: 'https://strava.test' };
const ORIGIN = { Origin: 'https://game.example', 'Content-Type': 'application/json' };
const post = (path, body, headers = ORIGIN) => new Request(`https://w.test${path}`, { method: 'POST', headers, body: JSON.stringify(body) });

function stubFetch(handler) {
  const calls = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return handler(String(url), init); };
  return { calls, restore: () => (globalThis.fetch = orig) };
}

test('exchange: forwards code with client secret and returns only tokens + athlete id', async () => {
  const s = stubFetch(() => Response.json({ access_token: 'a1', refresh_token: 'r1', expires_at: 999, athlete: { id: 42, firstname: 'X', city: 'Y' } }));
  try {
    const res = await worker.fetch(post('/exchange', { code: 'abc' }), env);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://game.example');
    assert.deepEqual(await res.json(), { access_token: 'a1', refresh_token: 'r1', expires_at: 999, athlete_id: 42 });
    assert.equal(s.calls[0].url, 'https://strava.test/oauth/token');
    const sent = new URLSearchParams(s.calls[0].init.body);
    assert.equal(sent.get('client_secret'), 'sekret');
    assert.equal(sent.get('grant_type'), 'authorization_code');
    assert.equal(sent.get('code'), 'abc');
  } finally { s.restore(); }
});

test('refresh: grant_type refresh_token; Strava 400 becomes 401 for the client', async () => {
  const s = stubFetch(() => new Response('{}', { status: 400 }));
  try {
    const res = await worker.fetch(post('/refresh', { refresh_token: 'r1' }), env);
    assert.equal(res.status, 401);
    assert.equal(new URLSearchParams(s.calls[0].init.body).get('grant_type'), 'refresh_token');
  } finally { s.restore(); }
});

test('CORS: other origins are refused; preflight only for the game origin', async () => {
  const bad = await worker.fetch(post('/exchange', { code: 'abc' }, { Origin: 'https://evil.example' }), env);
  assert.equal(bad.status, 403);
  const pre = await worker.fetch(new Request('https://w.test/exchange', { method: 'OPTIONS', headers: { Origin: 'https://game.example' } }), env);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS');
  const preBad = await worker.fetch(new Request('https://w.test/exchange', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(preBad.status, 403);
});

test('deauthorize: calls Strava and treats an already revoked token as success', async () => {
  const s = stubFetch(() => new Response('{}', { status: 401 }));
  try {
    const res = await worker.fetch(post('/deauthorize', { access_token: 'a1' }), env);
    assert.equal(res.status, 200);
    assert.equal(s.calls[0].url, 'https://strava.test/oauth/deauthorize');
  } finally { s.restore(); }
});

test('webhook: validates hub.challenge with the verify token', async () => {
  const ok = await worker.fetch(new Request('https://w.test/webhook?hub.mode=subscribe&hub.challenge=xyz&hub.verify_token=vt'), env);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { 'hub.challenge': 'xyz' });
  const bad = await worker.fetch(new Request('https://w.test/webhook?hub.mode=subscribe&hub.challenge=xyz&hub.verify_token=nope'), env);
  assert.equal(bad.status, 403);
});

test('webhook: events (incl. deauthorization) are acknowledged and nothing is fetched or stored', async () => {
  const s = stubFetch(() => { throw new Error('should not fetch'); });
  try {
    const ev = { aspect_type: 'update', object_type: 'athlete', object_id: 42, owner_id: 42, updates: { authorized: 'false' } };
    const res = await worker.fetch(new Request('https://w.test/webhook', { method: 'POST', body: JSON.stringify(ev) }), env);
    assert.equal(res.status, 200);
    assert.equal(s.calls.length, 0);
  } finally { s.restore(); }
});

test('input validation: missing or odd tokens are rejected', async () => {
  assert.equal((await worker.fetch(post('/exchange', {}), env)).status, 400);
  assert.equal((await worker.fetch(post('/refresh', { refresh_token: 'a b;' }), env)).status, 400);
  assert.equal((await worker.fetch(post('/nope', {}), env)).status, 404);
});
