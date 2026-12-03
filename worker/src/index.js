// Globe Runner auth Worker (Cloudflare Workers, free tier).
// Only three jobs plus disconnect – it never stores or forwards activity data:
//   POST /exchange     {code}           → tokens (OAuth authorization code exchange)
//   POST /refresh      {refresh_token}  → fresh tokens
//   POST /deauthorize  {access_token}   → revokes the app's access ("Disconnect Strava")
//   GET  /webhook                       → Strava subscription validation (hub.challenge)
//   POST /webhook                       → Strava events (incl. deauthorization); acknowledged, nothing stored
// Secrets (wrangler secret put): STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, WEBHOOK_VERIFY_TOKEN
// Vars (wrangler.toml): ALLOWED_ORIGIN, optional STRAVA_BASE (tests only)

const MAX_BODY = 4096;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
    const cors = origin && allowed.includes(origin) ? corsHeaders(origin) : null;

    // Strava calls the webhook server-to-server (no Origin, no CORS)
    if (url.pathname === '/webhook') return webhook(request, env, url);

    if (request.method === 'OPTIONS') {
      return cors ? new Response(null, { status: 204, headers: cors }) : new Response(null, { status: 403 });
    }
    if (!cors) return json({ error: 'origin_not_allowed' }, 403);
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);

    let body;
    try {
      const text = await request.text();
      if (text.length > MAX_BODY) return json({ error: 'too_large' }, 413, cors);
      body = JSON.parse(text || '{}');
    } catch {
      return json({ error: 'bad_json' }, 400, cors);
    }

    const base = env.STRAVA_BASE || 'https://www.strava.com';
    try {
      switch (url.pathname) {
        case '/exchange': {
          if (!isToken(body.code)) return json({ error: 'missing_code' }, 400, cors);
          const r = await token(base, env, { grant_type: 'authorization_code', code: body.code });
          if (!r.ok) return json({ error: 'exchange_failed', status: r.status }, r.status === 400 || r.status === 401 ? 401 : 502, cors);
          const t = await r.json();
          return json(pickTokens(t, true), 200, cors);
        }
        case '/refresh': {
          if (!isToken(body.refresh_token)) return json({ error: 'missing_refresh_token' }, 400, cors);
          const r = await token(base, env, { grant_type: 'refresh_token', refresh_token: body.refresh_token });
          if (!r.ok) return json({ error: 'refresh_failed', status: r.status }, r.status === 400 || r.status === 401 ? 401 : 502, cors);
          return json(pickTokens(await r.json(), false), 200, cors);
        }
        case '/deauthorize': {
          if (!isToken(body.access_token)) return json({ error: 'missing_access_token' }, 400, cors);
          const r = await fetch(`${base}/oauth/deauthorize`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${body.access_token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ access_token: body.access_token }),
          });
          // 401 means the token was already revoked – that's fine for "disconnect"
          return json({ ok: r.ok || r.status === 401 }, r.ok || r.status === 401 ? 200 : 502, cors);
        }
        default:
          return json({ error: 'not_found' }, 404, cors);
      }
    } catch {
      return json({ error: 'strava_unreachable' }, 502, cors);
    }
  },
};

function webhook(request, env, url) {
  if (request.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const challenge = url.searchParams.get('hub.challenge');
    const verify = url.searchParams.get('hub.verify_token');
    if (mode === 'subscribe' && challenge && env.WEBHOOK_VERIFY_TOKEN && verify === env.WEBHOOK_VERIFY_TOKEN) {
      return json({ 'hub.challenge': challenge }, 200);
    }
    return json({ error: 'forbidden' }, 403);
  }
  if (request.method === 'POST') {
    // Events (activity create/update/delete, athlete deauthorization) are acknowledged
    // immediately. Nothing is stored or forwarded: all player data lives in the
    // player's browser, which detects a revoked token on its next request (401)
    // and deletes its local Strava data.
    return new Response(null, { status: 200 });
  }
  return json({ error: 'method_not_allowed' }, 405);
}

function token(base, env, params) {
  return fetch(`${base}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, ...params }),
  });
}

/** Only what the browser needs – no athlete profile beyond the id. */
function pickTokens(t, withAthlete) {
  const out = { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at };
  if (withAthlete && t.athlete?.id) out.athlete_id = t.athlete.id;
  return out;
}

const isToken = (v) => typeof v === 'string' && v.length > 0 && v.length < 512 && /^[\w.\-]+$/.test(v);

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
}
