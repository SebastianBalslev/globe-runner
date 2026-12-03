// Public configuration. No secrets here: the Strava client secret lives only
// in the Cloudflare Worker (set with `wrangler secret put`).
export const CONFIG = {
  appName: 'Globe Runner',

  // Map tiles. OSM's own tile servers must NOT be used for a public app.
  // Get a free key from MapTiler (or swap in Stadia Maps) and restrict it to
  // your domain in the provider's dashboard. With an empty key the app falls
  // back to a built-in offline world map (Natural Earth, public domain).
  tiles: {
    url: 'https://api.maptiler.com/maps/dataviz/256/{z}/{x}/{y}.png?key={key}',
    darkUrl: 'https://api.maptiler.com/maps/dataviz-dark/256/{z}/{x}/{y}.png?key={key}',
    key: '',
    attribution:
      '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">© MapTiler</a> ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
    maxZoom: 12,
  },

  // Strava (filled in during phase 3)
  strava: {
    clientId: '',
    apiBase: 'https://www.strava.com/api/v3', // switch to https://api-v3.strava.com when Strava migrates
    authorizeUrl: 'https://www.strava.com/oauth/authorize',
    scope: 'read,activity:read_all',
    syncMinIntervalMs: 10 * 60 * 1000,
  },
  workerUrl: '',

  // Set to true once the official Strava brand assets are in icons/strava/
  // (download from Strava's brand guidelines page; see README "Strava compliance").
  stravaBrandAssets: false, // e.g. https://globe-runner-auth.<account>.workers.dev

  defaultRoute: 'world-tour',
};

// Local development only: override settings via localStorage, e.g.
//   localStorage.setItem('gr-dev-config', JSON.stringify({ workerUrl: 'http://localhost:8787', strava: {...} }))
// Ignored on any host other than localhost.
try {
  if (['localhost', '127.0.0.1'].includes(globalThis.location?.hostname)) {
    const o = JSON.parse(globalThis.localStorage?.getItem('gr-dev-config') || 'null');
    if (o) {
      Object.assign(CONFIG.strava, o.strava || {});
      if (o.workerUrl) CONFIG.workerUrl = o.workerUrl;
      if (o.tiles) Object.assign(CONFIG.tiles, o.tiles);
    }
  }
} catch { /* ignore */ }
