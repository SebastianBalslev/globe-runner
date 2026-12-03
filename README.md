# Globe Runner (working title)

Travel around the world on a map with the kilometres you really run (and optionally ride and swim). Activities come from Strava.

Mobile-first PWA · plain HTML/CSS/ES modules · no build step · GitHub Pages · one Cloudflare Worker for OAuth only · all player data stays in the player's own browser (IndexedDB).

## Status

| Phase | Content | Status |
|---|---|---|
| 1 | Foundation: PWA shell, route data, world map with route (incl. antimeridian), game engine `computeJourney` with tests, demo data | ✅ done |
| 2 | Onboarding: start city, direction, cycling, water crossings, scale, summary | ✅ done |
| 3 | Strava: Worker, OAuth, sync, rate limits, webhook, disconnect/delete | – |
| 4 | Sea legs: Ferry/Swim dialog, switching, Harbour km, map styles | – |
| 5 | Experience: post-sync animation, postcards, sights, passport, borders, journal | – |
| 6 | Achievements, statistics, forecast, replay | – |
| 7 | Release: privacy/terms, polish, offline, accessibility, Lighthouse, README | – |

## Run and test locally

```bash
npm test                      # unit tests (node --test, no dependencies)
python3 -m http.server 8080   # or: npm run serve
# open http://localhost:8080
```

On first visit the onboarding runs (intro → start city → direction → cycling → water crossings → scale → start date → connect → summary). Choose "Try with demo data" to get six months of fictional activities. The journey is stored in IndexedDB and survives reloads. *More → Start a new journey* or *Delete all my data* takes you back to onboarding. Open `window.__journey` in the console to inspect the full engine state.

Note: until phase 4 there is no Ferry/Swim dialog, so an "Ask me at every coast" journey waits at the first coast with its km parked as Harbour km.

Without a tile key in `js/config.js` the app uses a built-in offline world map (Natural Earth). With a MapTiler key it uses MapTiler tiles.

## Folder structure

```
index.html  manifest.json  sw.js  package.json (tests only)
css/app.css
js/
  config.js            tile URL + key, Strava client id, API base URL, Worker URL
  main.js              bootstrap
  core/geo.js          haversine (R = 6371), great-circle interpolation, antimeridian split/unwrap
  core/i18n.js         t('key', vars) from /i18n/<lang>.json
  core/format.js       "2 Dec 2026", "6,050 km", flags, local time
  game/rules.js        sport → rules per leg type (configurable table)
  game/scales.js       scale presets, ferry factor defaults
  game/route.js        route → legs for a start city and direction
  game/engine.js       computeJourney(activities, settings, legChoices, route) → state
  game/demo.js         demo data generator
  game/estimate.js     weekly volume (last 8 weeks) and duration estimates per scale
  storage/db.js        IndexedDB: journeys, activities (minimal fields), meta
  ui/dom.js            tiny DOM helpers, radio cards, confirm dialog
  ui/onboarding.js     the onboarding flow
  map/map.js           Leaflet setup (tiles or offline base map)
  map/layers.js        route, travelled track, stops, player
  (strava/, ui/ … from phase 2)
data/routes/world-tour.json   the World Tour (one stop per line)
data/land-110m.geojson        offline base map (Natural Earth, public domain)
i18n/en.json                  all UI text
icons/                        app icons (SVG + PNG, maskable)
vendor/leaflet-1.9.4/         Leaflet, pinned and vendored (works offline)
worker/                       Cloudflare Worker (phase 3)
tests/                        node --test
```

## Game rules

| Sport (Strava `sport_type`) | Land | Sea leg by **Ferry** | Sea leg by **Swim** |
|---|---|---|---|
| Run: `Run`, `TrailRun`, `VirtualRun` | ✅ | ✅ × ferry factor | ❌ |
| Ride: `Ride`, `GravelRide`, `MountainBikeRide`, `VirtualRide` (only if cycling is on) | ✅ 1:1 like running | ✅ × ferry factor | ❌ |
| Swim: `Swim` | ❌ | ❌ | ✅ 1:1 |
| Everything else (`EBikeRide`, `Walk`, `Hike` …) | ❌ | ❌ | ❌ |

Map km = real km × scale (× ferry factor on ferry legs). The table lives in `js/game/rules.js`.

- **Scales:** Legend 1:1, Ultra 1:2, Marathoner 1:5, Explorer 1:10, Traveller 1:25, Sprinter 1:50, Tourist 1:100.
- **Ferry factor:** ×3 by default, ×1 (off) by default for Legend.
- **Harbour km:** km that reach a coast before a mode is chosen, or that don't count in the chosen mode, are parked. They are used as soon as a mode where they count is chosen. If the crossing is finished without them, they are reported as unused. No km disappear silently.
- **Mode switches** are stored as `{legId, mode, changedAt}`. `legId` is the crossing id, e.g. `south-atlantic`. The engine replays activities and switches in time order, so a recalculation always gives the same result.

## The World Tour

77,360 km in total: 51,028 km over land and 26,333 km at sea, with 131 stops and 16 sea crossings. It is a closed loop that can be started in any `startable` city in both directions. The tests check this for every startable city in both directions.

Each stop has `id, name, type (city|landmark|sea), country, iso, continent, lat, lng, startable, tz, wiki`. Optional fields: `landmark` (a sight inside a city, e.g. Agra → Taj Mahal), and for sea stops `crossing, crossingName, waterKind, body`. Sea stops are waypoints. Consecutive sea stops with the same `crossing` form one crossing between two coastal stops.

Sea crossings: Baltic Sea, Aegean Sea, Mediterranean, Arabian Sea, South China Sea, Yellow Sea, Korea Strait, Pacific (Tokyo–Honolulu), Pacific (Honolulu–San Francisco), Straits of Florida, Gulf of Mexico, Caribbean Sea, South Atlantic, Strait of Gibraltar, English Channel, North Sea.

Oceania (Sydney, Auckland) is prepared as a later extension: the engine takes any route file, and stops can be added as a separate route or detour without changes to the engine.

## Decisions

1. **Standalone app** in its own repo. It shares no code with other projects.
2. **Route adjusted for geography.** I checked every land leg against Natural Earth coastlines (sampled every 10 km) and added stops or crossings where a "land" leg would otherwise run over open water:
   - Copenhagen → Berlin goes by ferry over the Baltic (Rostock). The way home goes overland via Kolding and Odense over the Belt bridges.
   - Istanbul → Athens is the Aegean crossing (Marmara, Dardanelles). Athens → Alexandria crosses the Mediterranean, then Giza and Cairo.
   - The Arabian route is Cairo → Petra → Riyadh → Liwa Oasis → Al Ain → Dubai.
   - Mumbai → Delhi → Agra (reversed so the route doesn't double back). Then Kathmandu → Dhaka → Bagan → Chiang Mai → Bangkok, and the Malay peninsula overland.
   - Singapore → Hong Kong is the South China Sea crossing. Beijing → Seoul crosses the Yellow Sea (Tianjin → Incheon). The Korea Strait crossing is Busan → Shimonoseki.
   - New landmarks: Great Wall, Mount Fuji, Grand Canyon, Niagara Falls, Gettysburg, Machu Picchu, Lake Titicaca, Salar de Uyuni, Iguazú Falls, Victoria Falls, Kilimanjaro.
   - Central America goes overland to Panama, then crosses the Caribbean from Colón to Cartagena, because the Darién Gap has no road.
   - Havana → Gulf of Mexico → Veracruz → Mexico City. Marrakech → Fes → Tangier → Strait of Gibraltar → Tarifa → Seville → Lisbon. Paris → Calais → Channel → Dover. London → Harwich → North Sea → Rotterdam.
3. **Small coastal clips count as land.** Land legs are straight great-circle lines, so they can clip bays or bridges (the worst case is about 25 km over the Little Belt). Only the named crossings are sea legs.
4. **A scale change recalculates the whole journey** with the new scale, as the spec says. Changes are recorded as history for the journal, Hall of Journeys and achievements. They are not applied piece by piece.
5. **The ferry factor is a journey setting:** 3 by default, 1 for Legend. Cycling on/off is locked when the journey starts.
6. **Time order:** activities are sorted by `start_date` (UTC), so they can be compared with mode-switch timestamps. `start_date_local` is kept as well, for Early Bird/Night Owl and display. Both count as "the date" in the minimal-storage list. The activity name is not stored.
7. **Harbour km belong to the crossing where they were parked.** They become "unused" when that crossing is finished.
8. **Border events** ("Welcome to …") fire on arrival at the first stop in a new country.
9. **No Turf.js.** The geo code is our own and tested, and Leaflet 1.9.4 is vendored. This keeps everything pinned, offline-capable and free of CDNs.
10. **Offline base map** (Natural Earth 110m) when no tile key is set, and when tiles cannot load.
11. **Worker endpoints:** the spec says "three tasks" but also "revoke via Worker". The plan is a fourth endpoint for disconnect. Strava's documented endpoint is `POST https://www.strava.com/oauth/deauthorize`, which I will check against the current docs in phase 3.
12. **Rendering over the date line:** lines are split at ±180°. Land polygons that cross it (Chukotka, Fiji) are unwrapped and duplicated.
13. **No external fonts** (Google Fonts would leak IP addresses). System fonts only, with a serif stack for headings.
14. **Estimates on the scale step:** the spec puts "Choose your scale" (step 6) before "Connect Strava" (step 8), so a new player has no history yet. They enter their own weekly volume (run, plus ride if cycling counts, plus swim if swimming may be used). If activities are already stored (a new journey after an earlier one), the real 8-week average is used instead. "Ask me at every coast" is estimated as ferry, and the page says so.
15. **Demo journeys start with the demo data**, six months back, whatever start date was chosen, so there is something to see. The summary says so.
16. **The ferry factor is not a separate onboarding step.** It follows the scale (×3, Legend ×1) and can be made adjustable in settings later.
17. **"Start a new journey"** marks the current journey as abandoned (kept in IndexedDB, not shown in the Hall of Journeys) and starts onboarding again. "Delete all my data" deletes the whole database.

## Open items

- The GitHub repo `SebastianBalslev/globe-runner` does not exist yet. Create it empty and the code can be pushed.
- Custom domain: recommended before the Strava review (it gives a stable callback domain and looks more serious). This is decided in phase 7.
