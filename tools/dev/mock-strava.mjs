// Mock Strava for local development and end-to-end tests. NOT used in production.
//   node tools/dev/mock-strava.mjs      (port 8788)
// Emulates: /oauth/authorize (auto-approves), /oauth/token, /oauth/deauthorize,
// /api/v3/athlete/activities (Bearer auth, paging, rate-limit headers).
// Test controls: POST /mock/add {km, sport, daysAgo}, POST /mock/delete {id},
// POST /mock/revoke, POST /mock/ratelimit (next API call → 429), GET /mock/state,
// GET /oauth/authorize?...&mock_deny=1 to simulate "Cancel".
import http from 'node:http';
import { generateDemoActivities } from '../../js/game/demo.js';

const PORT = Number(process.env.PORT || 8788);
const EXPIRES_IN = Number(process.env.MOCK_EXPIRES_IN || 21600);
let activities = generateDemoActivities({ endDate: new Date(), months: 2, seed: 7 }).map(({ demo, ...a }, i) => ({ ...a, id: 5000 + i, type: a.sport_type }));
let nextId = 9000;
let tokens = new Map(); // access_token -> expires_at
let refreshTokens = new Set();
let revoked = false;
let force429 = false;
let usage = [0, 0];
const rnd = () => Math.random().toString(36).slice(2, 12);

function issue() {
  const access = `acc_${rnd()}`;
  const refresh = `ref_${rnd()}`;
  const expires_at = Math.floor(Date.now() / 1000) + EXPIRES_IN;
  tokens.set(access, expires_at);
  refreshTokens.add(refresh);
  return { token_type: 'Bearer', access_token: access, refresh_token: refresh, expires_at, expires_in: EXPIRES_IN, athlete: { id: 4242, firstname: 'Mock' } };
}

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Expose-Headers': 'X-RateLimit-Limit, X-RateLimit-Usage, X-ReadRateLimit-Limit, X-ReadRateLimit-Usage', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
};
const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)); });

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') return send(res, 204);
  const raw = await readBody(req);
  const form = Object.fromEntries(new URLSearchParams(raw));
  let json = {};
  try { json = JSON.parse(raw || '{}'); } catch {}

  switch (url.pathname) {
    case '/oauth/authorize': {
      const back = new URL(url.searchParams.get('redirect_uri'));
      back.searchParams.set('state', url.searchParams.get('state'));
      if (url.searchParams.get('mock_deny') || process.env.MOCK_DENY) back.searchParams.set('error', 'access_denied');
      else {
        back.searchParams.set('code', `code_${rnd()}`);
        back.searchParams.set('scope', process.env.MOCK_SCOPE || url.searchParams.get('scope'));
      }
      revoked = false;
      res.writeHead(302, { Location: back.toString() });
      return res.end();
    }
    case '/oauth/token':
      if (form.client_secret !== 'dev-secret') return send(res, 401, { message: 'Bad client' });
      if (form.grant_type === 'authorization_code') return send(res, 200, issue());
      if (form.grant_type === 'refresh_token') {
        if (revoked || !refreshTokens.has(form.refresh_token)) return send(res, 400, { message: 'Bad Request' });
        refreshTokens.delete(form.refresh_token);
        const { athlete, ...t } = issue();
        return send(res, 200, t);
      }
      return send(res, 400, {});
    case '/oauth/deauthorize':
      revoked = true;
      tokens = new Map();
      refreshTokens = new Set();
      return send(res, 200, { access_token: form.access_token });
    case '/api/v3/athlete/activities': {
      const auth = (req.headers.authorization || '').replace(/^Bearer /, '');
      const exp = tokens.get(auth);
      if (revoked || !exp || exp < Date.now() / 1000) return send(res, 401, { message: 'Authorization Error' });
      usage = [usage[0] + 1, usage[1] + 1];
      const rl = { 'X-RateLimit-Limit': '200,2000', 'X-RateLimit-Usage': usage.join(','), 'X-ReadRateLimit-Limit': '100,1000', 'X-ReadRateLimit-Usage': usage.join(',') };
      if (force429) { force429 = false; return send(res, 429, { message: 'Rate Limit Exceeded' }, { ...rl, 'X-ReadRateLimit-Usage': '101,500' }); }
      const after = Number(url.searchParams.get('after') || 0) * 1000;
      const per = Number(url.searchParams.get('per_page') || 30);
      const page = Number(url.searchParams.get('page') || 1);
      const list = activities.filter((a) => Date.parse(a.start_date) > after).sort((a, b) => a.start_date.localeCompare(b.start_date));
      return send(res, 200, list.slice((page - 1) * per, page * per).map((a) => ({ ...a, name: 'Mock activity', map: { summary_polyline: 'xyz' } })), rl);
    }
    case '/mock/add': {
      const d = new Date(Date.now() - (json.daysAgo ?? 0) * 86400000);
      const iso = d.toISOString().replace(/\.\d+Z$/, 'Z');
      const a = { id: nextId++, sport_type: json.sport || 'Run', type: json.sport || 'Run', start_date: iso, start_date_local: iso, distance: (json.km ?? 10) * 1000, moving_time: 3000, total_elevation_gain: 20 };
      activities.push(a);
      return send(res, 200, a);
    }
    case '/mock/delete':
      activities = activities.filter((a) => a.id !== json.id);
      return send(res, 200, { ok: true });
    case '/mock/revoke': revoked = true; return send(res, 200, { ok: true });
    case '/mock/ratelimit': force429 = true; return send(res, 200, { ok: true });
    case '/mock/state': return send(res, 200, { count: activities.length, revoked, usage });
    default: return send(res, 404, { message: 'Not found' });
  }
}).listen(PORT, () => console.log(`mock Strava on http://localhost:${PORT}`));
