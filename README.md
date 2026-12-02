# Globe Runner (working title)

Travel around the world on a map, powered by the kilometres you actually run (and optionally ride and swim), imported from Strava.

Mobile-first PWA · plain HTML/CSS/ES modules · no build step · GitHub Pages · one Cloudflare Worker for OAuth only · all player data stays in the player's own browser (IndexedDB).

> Status: **planning**. No game code yet. See "Plan" and "Open questions".

---

## Plan

### Folder structure

```
globe-runner/
├── index.html                 # app shell (single page)
├── manifest.webmanifest       # PWA manifest (TWA-ready: icons 192/512 + maskable)
├── sw.js                      # service worker (app-shell + last-synced data offline)
├── config.js                  # tile URL + key, Strava client_id, API base, worker URL, redirect URI
├── css/
│   └── app.css                # design tokens, light/dark, mobile-first
├── js/
│   ├── main.js                # bootstrap, router (hash-based), screen switching
│   ├── core/
│   │   ├── geo.js             # haversine (R=6371), great-circle interpolation, antimeridian split/unwrap
│   │   ├── i18n.js            # loads /i18n/en.json, t('key', {vars})
│   │   └── events.js          # tiny pub/sub
│   ├── strava/
│   │   ├── auth.js            # OAuth (state, exchange, auto-refresh <5 min, revoke, 401 → reconnect)
│   │   ├── api.js             # Bearer header, paging, X-RateLimit-*, 429 backoff, 10-min sync throttle
│   │   ├── sync.js            # incremental sync + 7-day re-fetch (edits/deletions), minimal fields
│   │   └── demo.js            # "Try with demo data": 6 months of fictional runs/rides/swims
│   ├── game/
│   │   ├── rules.js           # SPORT RULES TABLE: sport_type → { land, ferry, swim } multipliers
│   │   ├── scales.js          # scale presets (incl. Legend = true 1:1, ferry factor off)
│   │   ├── journey.js         # journey state: start city, direction, scale, cycling lock, sea choices
│   │   ├── progress.js        # pure fn: activities + journey → position, leg, km per leg (re-derivable)
│   │   └── achievements.js    # countries, oceans, milestones
│   ├── map/
│   │   ├── map.js             # Leaflet setup, tiles from config, attribution
│   │   ├── route-layer.js     # planned route, travelled track, ferry (dashed) / swim (wavy) styles
│   │   └── marker.js          # live player position + animation
│   ├── storage/
│   │   └── db.js              # IndexedDB wrapper (journeys, activities, tokens, settings)
│   └── ui/
│       ├── onboarding.js      # start city, direction, scale, cycling Yes/No, sea default
│       ├── coast-dialog.js    # "You've reached the coast of …" Ferry or Swim
│       ├── activity-log.js    # list, greyed "Doesn't count on this leg", "View on Strava"
│       ├── postcards.js       # city/landmark cards with facts
│       ├── hall.js            # Hall of Journeys (finished journeys, settings shown)
│       └── settings.js        # VirtualRun/VirtualRide toggles, disconnect, delete all data
├── data/
│   ├── routes/
│   │   └── world-tour.json    # closed loop; stops: id, name, country, iso, lat, lng,
│   │                          #   startable, type city|landmark|sea, tz, wikipedia
│   │   └── (oceania.json)     # later: Sydney/Auckland detour (model supports multiple routes)
│   └── facts/
│       └── en.json            # postcard facts per stop id (kept separate from UI strings)
├── i18n/
│   └── en.json                # all UI text, achievements, postcards chrome
├── assets/
│   ├── icons/                 # app icons (no Strava look-alike)
│   └── brand/                 # official "Powered by Strava" + "Connect with Strava" assets
├── pages/
│   ├── privacy.html           # GDPR-friendly privacy policy (English)
│   └── terms.html
├── worker/
│   ├── src/index.js           # /exchange, /refresh, /revoke(*), /webhook — no activity data
│   └── wrangler.toml          # CORS origin; secrets via `wrangler secret put`
├── tests/
│   ├── index.html             # browser test runner (no build step)
│   ├── geo.test.js            # haversine, antimeridian (Tokyo→Honolulu)
│   ├── route.test.js          # world-tour is a closed loop, land/sea totals
│   └── rules.test.js          # sport × leg-type table
└── vendor/                    # Leaflet + Turf pinned (or pinned CDN URLs with SRI)
```

(*) The spec lists three Worker endpoints but also requires revoke "via Worker" — see Open questions.

### Key architecture choices

- **Game state is derived, not stored.** `progress.js` is a pure function of (journey settings, stored activity list). Only the minimal activity fields are cached; if the cache is wiped, a fresh sync rebuilds the journey exactly. This satisfies Strava's minimal-storage rule.
- **Rules table** in `rules.js` drives everything: `{ Run: { land: 1, ferry: 'ferryFactor', swim: 0 }, Swim: { land: 0, ferry: 0, swim: 1 }, ... }`. Cycling entries are only active if the journey locked "Count cycling = Yes".
- **Antimeridian:** route geometry is computed with longitude unwrapping (consecutive points never jump more than 180°), then split into Leaflet-safe segments for rendering.
- **Rate limits are shared by all players:** sync only on app open or manual "Sync", max once per 10 min, honour `X-RateLimit-*`, exponential backoff on 429.

### Phases

The phase list in the brief was cut off (see Open questions). Until confirmed, the working proposal is:

1. **Route & map** — world-tour.json, geo utils + tests (closed loop, land/sea totals, antimeridian), Leaflet map showing the full loop.
2. **Game engine + demo mode** — rules table, scales, journey/onboarding, progress, demo data, live position + travelled track, coast dialog.
3. **Strava** — Worker, OAuth, sync, activity log, disconnect/delete.
4. **World content** — postcards, facts, achievements, Hall of Journeys.
5. **PWA & going public** — manifest, service worker, privacy/terms, brand compliance, README "Going public".

---

## Decisions

- New standalone repo `globe-runner`; shares no code with other projects.
- Hash-based routing (GitHub Pages has no SPA fallback).
- Tests run in the browser (`tests/index.html`) and under Node (`node --test`) with no dependencies.

## Open questions

1. The brief stops mid-sentence at the coast dialog ("Dialogen viser est…"). Missing: the rest of the dialog, scale presets (only "Legend" is named), and the phase list.
2. Worker: spec says "only three tasks" but also "revoke via Worker". Proposed: add a 4th endpoint `/revoke`.
3. The GitHub repo `SebastianBalslev/globe-runner` does not exist yet.
