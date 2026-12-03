// Runs the Cloudflare Worker locally with Node (no wrangler needed) against the mock Strava.
//   node tools/dev/run-worker.mjs      (port 8787)
import http from 'node:http';
import worker from '../../worker/src/index.js';

const PORT = Number(process.env.PORT || 8787);
const env = {
  STRAVA_CLIENT_ID: 'dev-client',
  STRAVA_CLIENT_SECRET: 'dev-secret',
  WEBHOOK_VERIFY_TOKEN: 'dev-verify',
  ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN || 'http://localhost:8080',
  STRAVA_BASE: process.env.STRAVA_BASE || 'http://localhost:8788',
};

http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
  const request = new Request(`http://localhost:${PORT}${req.url}`, { method: req.method, headers: req.headers, body });
  const r = await worker.fetch(request, env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(PORT, () => console.log(`worker on http://localhost:${PORT} → ${env.STRAVA_BASE}`));
