// Service worker: offline app shell. Player data lives in IndexedDB, not here.
// Cross-origin requests (map tiles, Strava, Wikipedia) are never intercepted.
const VERSION = 'gr-v6';
const SHELL = [
  './', 'index.html', 'manifest.json', 'css/app.css',
  'vendor/leaflet-1.9.4/leaflet.js', 'vendor/leaflet-1.9.4/leaflet.css',
  'js/main.js', 'js/config.js', 'js/core/geo.js', 'js/core/i18n.js', 'js/core/format.js',
  'js/game/engine.js', 'js/game/route.js', 'js/game/rules.js', 'js/game/scales.js', 'js/game/demo.js',
  'js/map/map.js', 'js/map/layers.js', 'js/game/estimate.js', 'js/storage/db.js', 'js/ui/dom.js', 'js/ui/onboarding.js', 'js/ui/panel.js', 'js/ui/activity-log.js', 'js/ui/more.js', 'js/ui/toast.js', 'js/ui/sea.js', 'js/ui/passport.js', 'js/ui/postcard.js', 'js/ui/stamps.js', 'js/game/journal.js', 'js/game/moments.js', 'js/map/animate.js', 'js/wiki/wiki.js', 'js/core/time.js', 'js/game/achievements.js', 'js/game/stats.js', 'js/ui/charts.js', 'js/ui/stats-view.js', 'js/map/replay.js', 'js/ui/strava-brand.js', 'js/strava/logic.js', 'js/strava/errors.js', 'js/strava/auth.js', 'js/strava/api.js', 'js/strava/sync.js',
  'i18n/en.json', 'data/routes/world-tour.json', 'data/land-110m.geojson', 'data/greetings.json', 'data/seas.json', 'data/achievements.json',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Stale-while-revalidate for same-origin GETs
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
