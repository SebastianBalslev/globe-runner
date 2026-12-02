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
  workerUrl: '', // e.g. https://globe-runner-auth.<account>.workers.dev

  defaultRoute: 'world-tour',
};
