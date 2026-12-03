# Globe Runner (working title)

Travel around the world on a map with the kilometres you really run (and optionally ride and swim). Activities come from Strava.

Mobile-first PWA · plain HTML/CSS/ES modules · no build step · GitHub Pages · one Cloudflare Worker for OAuth only · all player data stays in the player's own browser (IndexedDB).

## Status

| Phase | Content | Status |
|---|---|---|
| 1 | Foundation: PWA shell, route data, world map with route (incl. antimeridian), game engine `computeJourney` with tests, demo data | ✅ done |
| 2 | Onboarding: start city, direction, cycling, water crossings, scale, summary | ✅ done |
| 3 | Strava: Worker, OAuth, sync, rate limits, webhook, disconnect/delete | ✅ done (needs your Strava app + Cloudflare deploy) |
| 4 | Sea legs: Ferry/Swim dialog, switching, Harbour km, map styles | ✅ done |
| 5 | Experience: post-sync animation, postcards, sights, passport, borders, journal | ✅ done |
| 6 | Achievements, statistics, forecast, replay | ✅ done |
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

## Setup (going live with Strava)

### 1. Create a Strava API app
1. Go to <https://www.strava.com/settings/api> and create an app.
2. **Application name:** "Globe Runner" (it must not contain "Strava"). **Category:** e.g. "Visualizer".
3. **Website:** `https://sebastianbalslev.github.io/globe-runner/`
4. **Authorization Callback Domain:** `sebastianbalslev.github.io` (domain only, no path). Use your own domain here if you add one.
5. Upload the app icon (`icons/icon-512.png`).
6. Note the **Client ID** and **Client Secret**. The secret goes only into the Worker, never into the repo.

### 2. Deploy the Worker (Cloudflare, free tier)
```bash
cd worker
npx wrangler login
npx wrangler secret put STRAVA_CLIENT_ID       # paste the Client ID
npx wrangler secret put STRAVA_CLIENT_SECRET   # paste the Client Secret
npx wrangler secret put WEBHOOK_VERIFY_TOKEN   # any long random string, e.g. `openssl rand -hex 24`
npx wrangler deploy                            # prints https://globe-runner-auth.<account>.workers.dev
```
`ALLOWED_ORIGIN` in `worker/wrangler.toml` is the game's origin (`https://sebastianbalslev.github.io`). CORS only allows that origin.

### 3. Configure the game
In `js/config.js`, set `strava.clientId` to your Client ID and `workerUrl` to the Worker URL. Commit and push. The "Connect with Strava" button is enabled once both are set.

### 4. Create the webhook subscription (once)
```bash
curl -X POST https://www.strava.com/api/v3/push_subscriptions \
  -F client_id=CLIENT_ID -F client_secret=CLIENT_SECRET \
  -F callback_url=https://globe-runner-auth.<account>.workers.dev/webhook \
  -F verify_token=YOUR_WEBHOOK_VERIFY_TOKEN
```
Strava calls `GET /webhook?hub.challenge=…` and the Worker echoes the challenge. After that, events (including deauthorizations) are POSTed to the Worker, which acknowledges them and stores nothing.

### 5. Map tiles
Create a free MapTiler key at <https://cloud.maptiler.com/>, restrict it to your domain, and put it in `js/config.js` → `tiles.key`. Without a key the built-in offline map is used.

### 6. GitHub Pages
Settings → Pages → Deploy from branch `main`, folder `/ (root)`.

### Local development with mock Strava
No real Strava account is needed:
```bash
node tools/dev/mock-strava.mjs   # :8788 – fake OAuth + activities with rate-limit headers
node tools/dev/run-worker.mjs    # :8787 – the real Worker code, pointed at the mock
python3 -m http.server 8080
```
Then in the browser console on `http://localhost:8080`:
```js
localStorage.setItem('gr-dev-config', JSON.stringify({ workerUrl: 'http://localhost:8787',
  strava: { clientId: 'dev-client', authorizeUrl: 'http://localhost:8788/oauth/authorize', apiBase: 'http://localhost:8788/api/v3' } }))
```
This override only works on localhost. The mock has test controls: `POST /mock/add {km, sport, daysAgo}`, `/mock/delete {id}`, `/mock/revoke`, `/mock/ratelimit`.

## Strava compliance

How the app follows Strava's API Agreement and Brand Guidelines. **Verify every point against the current documents before applying for review.** The documentation pages could not be read from the build environment, so the details below come from the API as it is known.

| Requirement | How Globe Runner complies |
|---|---|
| App name and logo must not contain "Strava" or resemble its brand | Name "Globe Runner"; logo is a globe with a crimson route. Strava orange (#FC5200) is used only for Strava elements. |
| "Connect with Strava" button | `js/ui/strava-brand.js`. Drop the official SVGs into `icons/strava/` and set `stravaBrandAssets: true` in `config.js`. Until then a text button in Strava orange is shown. |
| "Powered by Strava" | Shown in More → Strava (official logo once the assets are added). |
| "View on Strava" at each activity | Every Strava activity in the log links to `https://www.strava.com/activities/{id}`, in #FC5200, bold and underlined. Demo activities have no link. |
| Data only shown to the athlete | No accounts, no server database, no leaderboards, friends or sharing. Data never leaves the player's browser except to Strava itself. |
| No AI features using Strava data | None. |
| Minimal storage | Only `id, sport_type, start_date, start_date_local, distance, moving_time, total_elevation_gain` are stored (not name, map, heart rate). Game km are derived, not stored; the whole journey can be rebuilt by a new sync. |
| Token in the Authorization header | Always `Authorization: Bearer …` (`js/strava/api.js`). |
| Rate limits (shared by all players) | Sync only on app open or "Sync", at most every 10 minutes. `X-RateLimit-*` and `X-ReadRateLimit-*` are read; at 90 % of a window syncing pauses until the window resets. On a 429 syncing pauses and a friendly message is shown. The first import starts at the journey's start date. |
| Deauthorization | The webhook receives deauthorize events. Because nothing is stored on the server, the browser detects revoked access on its next request (401 or refused refresh), deletes all local Strava data and shows "Reconnect Strava". |
| Disconnect | "Disconnect Strava" revokes via the Worker (`POST /oauth/deauthorize`), then deletes tokens and Strava activities locally. |
| Delete data | "Delete all my data" deletes the whole IndexedDB database (after disconnecting). |

## Going public

New Strava API apps can connect only **1 athlete** (the owner). They can be raised to **10** from the app's settings page. More than 10 requires Strava's review. To prepare:

1. **Own domain (recommended):** a stable callback domain looks more trustworthy. Point it at GitHub Pages and update the callback domain, `ALLOWED_ORIGIN` and the webhook.
2. **Brand assets:** add the official "Connect with Strava" and "Powered by Strava" files, and set `stravaBrandAssets: true`.
3. **Privacy Policy and Terms** pages (phase 7), linked from the app and from the Strava app settings.
4. **Webhook subscription active** (step 4 above). Show that deauthorization deletes data.
5. **Screenshots** of every place Strava data appears: map, activity log with "View on Strava", More/Strava section with "Powered by Strava", and the connect screen.
6. **Demo mode** lets reviewers try everything without an account.
7. Describe the app: personal, single-player, no social features, no server-side data, no AI.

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
  game/estimate.js     weekly volume (last 8 weeks), duration estimates per scale and per crossing
  storage/db.js        IndexedDB: journeys, activities (minimal fields), meta
  ui/dom.js            tiny DOM helpers, radio cards, confirm dialog
  ui/onboarding.js     the onboarding flow
  ui/panel.js, ui/activity-log.js, ui/more.js, ui/toast.js, ui/strava-brand.js
  strava/logic.js      pure helpers: rate limits, sync window, merge, redirect validation
  strava/auth.js       OAuth, token refresh via Worker, disconnect, revocation handling
  strava/api.js        REST calls (Bearer header, rate-limit headers, 401/429)
  strava/sync.js       incremental sync with 7-day re-fetch
  map/map.js           Leaflet setup (tiles or offline base map)
  map/layers.js        route, travelled track (land solid, ferry dashed, swim wavy), stops, crossing badges, player
  ui/sea.js            coast dialog (ferry or swim), switching mid-crossing, sea stats
  ui/postcard.js       full-screen moments: postcards, border welcomes, sea stamps, sights, sea facts
  ui/passport.js       Passport tab: stamps, postcard album, journal
  ui/stamps.js         vintage SVG stamps generated from country code + date
  game/journal.js      journal timeline + passport summary (pure)
  game/moments.js      which moments to show after a sync, the "You ran … → … closer to …" line (pure)
  map/animate.js       marker animation along the route with the camera following
  wiki/wiki.js         Wikipedia summary + geosearch, cached in IndexedDB
  core/time.js         time zone offsets, local hour, day/night
  game/achievements.js evaluates data/achievements.json (pure, with unlock dates)
  game/stats.js        weekly/monthly series, records, travel split, forecast, weekly goal (pure)
  ui/charts.js         SVG stacked columns, share bar and progress ring (no library)
  ui/stats-view.js     Stats tab: overview, achievements, activity log
  map/replay.js        "Replay journey" in about 20 seconds
data/routes/world-tour.json   the World Tour (one stop per line)
data/land-110m.geojson        offline base map (Natural Earth, public domain)
data/greetings.json           local greeting per country ("Merhaba!")
data/seas.json                depth and wildlife facts per sea crossing
data/achievements.json        51 achievements (rules + parameters; text in i18n)
i18n/en.json                  all UI text
icons/                        app icons (SVG + PNG, maskable)
vendor/leaflet-1.9.4/         Leaflet, pinned and vendored (works offline)
worker/                       Cloudflare Worker: src/index.js, wrangler.toml
tools/dev/                    mock Strava + local Worker runner (development only)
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
11. **Worker endpoints:** the spec says "three tasks" but also "revoke via Worker", so the Worker has a fourth endpoint, `/deauthorize`. It calls Strava's `POST https://www.strava.com/oauth/deauthorize`. The spec's `/oauth/revoke` is not a Strava endpoint as far as I know; check this against the current docs.
12. **Rendering over the date line:** lines are split at ±180°. Land polygons that cross it (Chukotka, Fiji) are unwrapped and duplicated.
13. **No external fonts** (Google Fonts would leak IP addresses). System fonts only, with a serif stack for headings.
14. **Estimates on the scale step:** the spec puts "Choose your scale" (step 6) before "Connect Strava" (step 8), so a new player has no history yet. They enter their own weekly volume (run, plus ride if cycling counts, plus swim if swimming may be used). If activities are already stored (a new journey after an earlier one), the real 8-week average is used instead. "Ask me at every coast" is estimated as ferry, and the page says so.
15. **Demo journeys start with the demo data**, six months back, whatever start date was chosen, so there is something to see. The summary says so.
16. **The ferry factor is not a separate onboarding step.** It follows the scale (×3, Legend ×1) and can be made adjustable in settings later.
17. **"Start a new journey"** marks the current journey as abandoned (kept in IndexedDB, not shown in the Hall of Journeys) and starts onboarding again. "Delete all my data" deletes the whole database.
18. **Disconnect keeps the journey settings** (start city, scale, choices), not Strava data. Reconnecting rebuilds the journey from Strava.
19. **Revoked access:** when Strava answers 401, or refuses a token refresh, all local Strava data is deleted (Strava's rule on deauthorization) and "Reconnect Strava" is shown.
20. **The activity name is not stored** (not in the minimal list). The log shows sport type, date and distance.
21. **Stats tab** holds the activity log until statistics arrive in phase 6.
22. **Toast messages** for sync results and errors, in friendly English.
23. **Coast dialog** appears when the journey is "awaiting a choice": on app open and after a sync, once per crossing per app session. "Decide later" closes it; the panel keeps a *Choose* button and the km keep collecting in the harbour.
24. **A choice is timestamped "now".** Activities dated before the choice are replayed first (and parked in the harbour), then the choice uses them. An activity uploaded late but dated before a switch counts in the mode that was active at its date – this keeps the engine deterministic.
25. **Switching** offers only the other mode, with an estimate for the rest of the crossing and the harbour km it would use. Progress is never lost.
26. **Crossing estimates** use the last 8 weeks of the journey's own activities: ferry = (run + ride if on) × scale × ferry factor, swim = swim × scale. If the harbour already covers the rest, the dialog says "Right away".
27. **Map styles:** travelled land solid, ferry dashed, swim as a wavy line (a sine wave in screen pixels, rebuilt on zoom). Remaining sea legs are dashed (ferry planned), thin wavy (swim planned) or dotted (undecided). Badges are shown only for finished crossings and the current one, to keep the world view tidy.
28. **Unused harbour km:** when a crossing is finished in another mode, the km left in its harbour are marked on the activity as "Not used – the crossing was finished in another mode".
29. **Sea stats** (crossings done, ferried, swum, mixed, swim km at sea, and a list of all 16 crossings) are on the Stats tab. A crossing is "mixed" when both modes moved you across it.

30. **New engine events** (all deterministic, with the route km where they happen): `border` (arriving at the first stop in another country; `first` marks a new country), `timezone` (standard UTC offset differs from the last land stop – daylight saving is ignored so the result never depends on the date), `dateline`, `equator` and `sea-halfway` (exact points on the route, found by bisection along the great circle).
31. **Borders are detected at route stops**, as the spec suggests: "Welcome to Türkiye 🇹🇷" appears on arrival at the first stop in the new country.
32. **Moments after a sync:** the marker travels from the old to the new position (1.5–6 s, camera follows; instant with `prefers-reduced-motion`). Then a line like "You ran 8.2 km and rode 40 km → 482 km closer to Istanbul", then postcards, welcomes, sea stamps and milestones. Events already shown are remembered per journey (`seen:<journeyId>` in IndexedDB), so nothing is shown twice.
33. **Big jumps** (first import, holidays): more than 3 new places give one summary card ("You reached 14 new places and 11 new countries") plus the postcard of the latest place, so the player isn't buried in cards. Everything is still in the album and journal.
34. **Postcards** use the Wikipedia REST summary (image + first 3 sentences) with a CC BY-SA attribution and a "Read more on Wikipedia" link. A postcard also shows local time with ☀️/🌙, the local greeting, the flag, a country stamp and how far you have travelled. Answers are cached in IndexedDB for 30 days and shown from cache offline.
35. **Sights near you:** when the player has moved on to a new route segment (on land), Wikipedia geosearch (10 km radius) is called for the virtual position, and a toast offers "🔭 3 sights near you". The map also has a sights button. Lists, stations and administrative pages are filtered out. Sights the player opens are noted in the journal as "Spotted: …".
36. **Privacy note for phase 7:** Wikipedia requests send the virtual map position and article titles to Wikipedia – never Strava data or anything about the player. This goes into the privacy policy.
37. **Sea facts** (depth and wildlife) are hand-written in `data/seas.json` and only include well-known facts; where a reliable depth wasn't known, it is left out. The ⓘ button in the sea row opens them with the Wikipedia summary of the sea.
38. **Passport:** one stamp per country (four stamp shapes and seven ink colours, chosen from the country code, so a country always looks the same), sea stamps ("Crossed by ferry / swimming / ferry + swim"), countries X/Y, continents, time zone changes and the date line. Continents are counted from the stops actually visited (the US has stops in both North America and Oceania).
39. **Journal:** newest first, grouped by day, showing activities, arrivals, borders, coasts, halfway points, crossings, ferry/swim choices, time zones, the date line, the equator, scale changes and spotted sights. It shows the 150 newest entries.
40. **Scale change** is in More → Change scale. It recalculates the whole journey and is logged in `scaleHistory` (journal + More: "Explorer → Marathoner, 3 Mar 2027"). The ferry factor follows the new scale's default unless the player had a custom one. After a scale change, the current events are marked as seen, so old arrivals don't pop up as new postcards.

41. **51 achievements** in `data/achievements.json`. Each has a `rule` (single, total, swimCrossing, seaSwim, streak, timeOfDay, weeks, elevation, countries, continent, ocean, event, trueLegend, pureRunner, noShortcuts, fish, finishWithin) and parameters, so new ones can be added without code. Names and descriptions are in `i18n/en.json` (`achievement.<id>`); a test checks that every achievement has both.
42. **Achievements count the journey's activities** (from the start date, sports that count for this journey). Each achievement gets the date it was earned from the activity or event that unlocked it, so a recalculation (new scale, re-sync) gives the same dates. Cycling achievements are hidden when cycling is off. "Phileas Fogg" stays a secret until earned.
43. **Interpretations:** "first country" = first border into a new country; "10/25/50 countries" includes the home country; the home continent is unlocked from the start; "Ocean Swimmer" = swimming the Atlantic crossing or one of the two Pacific stretches; "every ocean" = one achievement each for the Atlantic, Pacific (both stretches) and Indian Ocean (Arabian Sea); "True Legend" = finished at 1:1, ferry factor ×1 and no scale change; "Pure Runner" = no land km by cycling; "Phileas Fogg" = from the first counted km to home in ≤ 80 days. Early Bird/Night Owl use the activity's local start time (before 07:00 / from 21:00).
44. **New achievements** are shown as cards after the other moments – at most 3, then a toast "…and N more". Shown ids are remembered per journey.
45. **Forecast** uses the last 4 weeks (as the spec says), the chosen scale, the ferry factor and the planned mode for each remaining sea ("ask" is estimated as ferry). On a sea leg it shows two dates: with the ferry and with swimming for the current crossing.
46. **Weekly goal:** suggested from the 8-week average of counted km, rounded up to 5 km; the player can adjust it in steps of 5 km (stored on the journey).
47. **Charts** are plain SVG: stacked columns per week (12 weeks) or month (12 months), real km or map km, with a legend, hover/focus tooltips and a table view. The sport colours for charts were checked with a colour-blindness validator; the run/ride pair sits in the "allowed with secondary encoding" band, so charts always have a legend, 2px gaps between segments and a table view.
48. **Replay** draws the travelled track again over about 20 seconds with the camera following (6 seconds and a fixed camera with `prefers-reduced-motion`), and shows the date as it goes. It can be stopped at any time.
49. **Hall of Journeys** (More tab): when a journey is finished it is saved with its choices (start, direction, cycling, sea default, scale and scale changes) and how many days it took.
50. **Dates** are always written as "2 Dec 2026" with fixed month names (some browsers write "Sept" in British English).

## Open items

- Custom domain: recommended before the Strava review (it gives a stable callback domain and looks more serious). This is decided in phase 7.
