// App bootstrap: onboarding → journey → map, panel, log; Strava login and sync.
import { CONFIG } from './config.js';
import { loadLanguage, t, translateDom } from './core/i18n.js';
import { computeJourney } from './game/engine.js';
import { generateDemoActivities } from './game/demo.js';
import { createMap, fitWorld } from './map/map.js';
import { drawJourney, drawPlayer, playerIcon } from './map/layers.js';
import * as db from './storage/db.js';
import * as auth from './strava/auth.js';
import { sync } from './strava/sync.js';
import { runOnboarding } from './ui/onboarding.js';
import { renderPanel } from './ui/panel.js';
import { renderMore } from './ui/more.js';
import { toast } from './ui/toast.js';
import { seaDialog, withChoice } from './ui/sea.js';
import { renderStats, setStatsTab } from './ui/stats-view.js';
import { evaluateAchievements } from './game/achievements.js';
import { replay } from './map/replay.js';
import { renderPassport } from './ui/passport.js';
import { showPostcard, showWelcome, showCrossed, showMilestone, showSight, showSightsList, showSeaFacts, showAchievement } from './ui/postcard.js';
import { selectMoments, eventKey, syncSummary } from './game/moments.js';
import { changeScale } from './game/scales.js';
import { animateAlong, durationFor } from './map/animate.js';
import { pathBetween } from './game/route.js';
import { geosearch, pickSights } from './wiki/wiki.js';
import { formatDistance, formatDate } from './core/format.js';

const $ = (id) => document.getElementById(id);
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const app = { route: null, land: null, greetings: {}, seas: {}, achievementDefs: [], achievements: [], replaying: null, journey: null, state: null, acts: [], map: null, layers: null, player: null, prompted: new Set(), busy: false };

async function loadJSON(path) {
  const res = await fetch(new URL(`../${path}`, import.meta.url));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function createJourney({ settings, source }) {
  const now = new Date();
  const journey = { id: `j-${now.getTime()}`, createdAt: now.toISOString(), status: 'active', source, settings, legChoices: [], scaleHistory: [] };
  if (source === 'demo') {
    const demo = generateDemoActivities({ endDate: now, months: 6, seed: 42 });
    const old = await db.getAllActivities();
    await db.deleteActivities(old.filter((a) => a.demo).map((a) => a.id));
    await db.putActivities(demo.map(db.minimalActivity));
    // Demo journeys start with the demo data, so there is something to see
    journey.settings = { ...settings, startDate: demo[0].start_date_local.slice(0, 10) };
  }
  await db.putJourney(journey);
  await db.setMeta('currentJourneyId', journey.id);
  return journey;
}

/** Activities that belong to this journey's source. */
async function journeyActivities() {
  const all = await db.getAllActivities();
  return all.filter((a) => (app.journey.source === 'demo' ? a.demo : !a.demo));
}

const seenKey = () => `seen:${app.journey.id}`;
const sightsKey = () => `sights:${app.journey.id}`;
const achKey = () => `ach:${app.journey.id}`;

async function render({ animateFrom = null } = {}) {
  const acts = await journeyActivities();
  app.acts = acts;
  app.state = computeJourney(acts, app.journey.settings, app.journey.legChoices, app.route);
  window.__journey = app.state; // handy for debugging in the console
  app.layers?.remove();
  app.player?.remove();
  app.layers = drawJourney(app.map, app.state, { onCrossingClick: (c) => app.state.currentCrossing?.id === c.id && openSeaDialog() });
  if (animateFrom && animateFrom.traveledKm < app.state.traveledKm) {
    // start at the old position and travel to the new one
    app.player = drawPlayer(app.map, { ...app.state, position: animateFrom.position }, t('map.you'));
    const pts = pathBetween(app.state.legs, animateFrom.traveledKm, app.state.traveledKm, 20);
    await animateAlong(app.map, app.player, pts, { durationMs: durationFor(app.state.traveledKm - animateFrom.traveledKm) });
  } else {
    app.player = drawPlayer(app.map, app.state, t('map.you'));
  }
  renderPanel(app.state, { onSea: openSeaDialog, onSeaFacts: openSeaFacts });
  app.achievements = evaluateAchievements(app.achievementDefs, { state: app.state, activities: acts, journey: app.journey });
  await recordFinish();
  renderStatsView();
  await renderPassportView();
  const strava = {
    connected: await auth.isConnected(),
    lastSyncAt: await db.getMeta('lastSyncAt'),
    connect: () => auth.startAuth(),
    disconnect: () => auth.disconnect(),
  };
  renderMore($('view-more'), { state: app.state, journey: app.journey, journeys: await db.getAllJourneys(), strava, onScale: changeJourneyScale });
  await renderSyncButton(strava);
}

function renderStatsView() {
  renderStats($('view-stats'), {
    state: app.state,
    activities: app.acts,
    journey: app.journey,
    achievements: app.achievements,
    onGoal: async (goal) => {
      app.journey = { ...app.journey, weeklyGoal: goal };
      await db.putJourney(app.journey);
      renderStatsView();
    },
  });
}

/** A finished journey goes into the Hall of Journeys (once). */
async function recordFinish() {
  const st = app.state;
  if (!st.finished || app.journey.status === 'finished') return;
  const start = st.legs[0].from;
  const days = st.startedAt ? Math.max(1, Math.round((Date.parse(st.finishedAt) - Date.parse(st.startedAt)) / 86400000)) : null;
  app.journey = { ...app.journey, status: 'finished', finishedAt: st.finishedAt, summary: { startName: start.name, startIso: start.iso, days, countries: st.countries.length, totalKm: st.totalKm } };
  await db.putJourney(app.journey);
}

/** Replay the whole journey in ~20 s. */
async function startReplay() {
  if (app.replaying) return;
  if (!(app.state.traveledKm > 0)) {
    toast(t('replay.nothing'));
    return;
  }
  const bar = $('replay-bar');
  bar.hidden = false;
  $('replay-date').textContent = t('replay.start');
  app.layers?.remove();
  app.player?.remove();
  const icon = playerIcon(app.state);
  app.replaying = replay(app.map, app.state, {
    durationMs: reduceMotion() ? 6000 : 20000,
    follow: !reduceMotion(),
    makeMarker: (s) => globalThis.L.marker([s.lat, s.lng], { icon: globalThis.L.divIcon({ className: 'player-marker', html: `<span class="player-face">${icon}</span>`, iconSize: [40, 40], iconAnchor: [20, 20] }), interactive: false, keyboard: false }),
    onTick: ({ date }) => {
      if (date) $('replay-date').textContent = `🎞️ ${formatDate(date)}`;
    },
  });
  await app.replaying.done;
  app.replaying = null;
  bar.hidden = true;
  await render();
  toast(t('replay.done'));
}

async function renderPassportView() {
  const sights = (await db.getMeta(sightsKey())) ?? [];
  renderPassport($('view-passport'), app.state, { scaleHistory: app.journey.scaleHistory ?? [], sights, startedAt: app.journey.settings.startDate, units: 'km' }, {
    onPostcard: (stop, e) => openPostcard(stop, e),
    onSight: (s) => openSight(s),
  });
}

function openPostcard(stop, e) {
  return showPostcard(stop, { km: e?.km, at: e?.at, startName: app.state.legs[0].from.name, greetings: app.greetings, onSight: openSight });
}

async function openSight(sight) {
  const log = (await db.getMeta(sightsKey())) ?? [];
  if (!log.some((x) => x.title === sight.title)) {
    log.push({ title: sight.title, pageid: sight.pageid ?? null, seenAt: new Date().toISOString() });
    await db.setMeta(sightsKey(), log);
  }
  await showSight(sight);
  await renderPassportView();
}

function openSeaFacts() {
  const c = app.state.currentCrossing;
  if (c) showSeaFacts(c, app.seas[c.id]);
}

async function changeJourneyScale(id) {
  app.journey = changeScale(app.journey, id);
  await db.putJourney(app.journey);
  // a new scale moves the player: don't replay old arrivals as new moments
  await markAllSeen();
  await render();
  await db.setMeta(achKey(), app.achievements.filter((a) => a.unlocked).map((a) => a.id));
  toast(t('more.scaleChanged', { scale: t(`scale.${id}.name`) }));
}

async function markAllSeen() {
  const acts = await journeyActivities();
  const st = computeJourney(acts, app.journey.settings, app.journey.legChoices, app.route);
  await db.setMeta(seenKey(), st.events.map(eventKey));
}

/** Postcards, welcomes, stamps and milestones for events not shown before. */
async function showMoments() {
  const seen = new Set((await db.getMeta(seenKey())) ?? []);
  const moments = selectMoments(app.state.events, seen);
  for (const e of app.state.events) seen.add(eventKey(e));
  await db.setMeta(seenKey(), [...seen]);
  const stops = new Map(app.state.legs.map((l) => [l.to.id, l.to]));
  for (const m of moments) {
    const e = m.event;
    if (m.kind === 'postcard') await openPostcard(stops.get(e.stopId), e);
    else if (m.kind === 'welcome') await showWelcome(e);
    else if (m.kind === 'crossed') await showCrossed(app.state.crossings[e.crossing], e.how, e.at);
    else if (m.kind === 'sea-halfway') await showMilestone('🧭', t('moment.halfway', { sea: app.state.crossings[e.crossing].name }));
    else if (m.kind === 'dateline') await showMilestone('📅', t('moment.dateline'));
    else if (m.kind === 'equator') await showMilestone('🌐', t(`moment.equator.${e.toward}`));
    else if (m.kind === 'journey-halfway') await showMilestone('🌍', t('moment.halfwayWorld'));
    else if (m.kind === 'achievement') await showAchievement(m.achievement);
    else if (m.kind === 'finish') await showMilestone('🏁', t('panel.finished', { city: app.state.legs[0].from.name }));
    else if (m.kind === 'summary') await showMilestone('🗺️', t(m.seas ? 'moment.summarySeas' : 'moment.summary', { cities: m.cities, countries: m.countries, seas: m.seas }));
  }
  await showNewAchievements();
}

/** Cards for newly unlocked achievements (max 3, the rest in one toast). */
async function showNewAchievements() {
  const seen = new Set((await db.getMeta(achKey())) ?? []);
  const fresh = app.achievements.filter((a) => a.unlocked && !seen.has(a.id));
  if (!fresh.length) return;
  await db.setMeta(achKey(), [...seen, ...fresh.map((a) => a.id)]);
  for (const a of fresh.slice(0, 3)) await showAchievement(a);
  if (fresh.length > 3) toast(t('achievements.more', { n: fresh.length - 3 }), { action: t('achievements.show'), onAction: () => openStatsTab('achievements') });
}

function openStatsTab(tab) {
  setStatsTab(tab);
  renderStatsView();
  document.getElementById('tab-stats')?.click();
}

/** Sights near the player: looked up when a new route point was passed. */
async function lookupSights() {
  const p = app.state.position;
  const all = await geosearch(p.lat, p.lng);
  return pickSights(all);
}

async function openSightsList() {
  const sights = await lookupSights();
  await showSightsList(sights, { onOpen: openSight });
}

async function maybeSightsToast() {
  const legKey = `sightsLeg:${app.journey.id}`;
  const last = await db.getMeta(legKey);
  const leg = app.state.position.legIndex;
  if (last === leg || app.state.status !== 'land') return;
  await db.setMeta(legKey, leg);
  const sights = await lookupSights();
  if (sights.length) toast(t('sights.toast', { n: sights.length }), { action: t('sights.show'), onAction: () => showSightsList(sights, { onOpen: openSight }), duration: 8000 });
}

/** Coast dialog (choose) or switch dialog (mid-crossing). */
async function openSeaDialog() {
  const c = app.state.currentCrossing;
  if (!c || document.querySelector('dialog[open]')) return;
  const mode = await seaDialog(app.state, app.acts);
  if (!mode || mode === c.mode) return;
  app.journey = withChoice(app.journey, c.id, mode);
  await db.putJourney(app.journey);
  await render();
  toast(t(c.mode ? 'toastSea.switched' : 'toastSea.chosen', { mode: t(`mode.${mode}`), sea: c.name }));
}

/** Ask at the coast once per crossing per app session. */
function maybePromptCoast() {
  const c = app.state.currentCrossing;
  if (app.state.status !== 'awaiting-choice' || app.prompted.has(c.id)) return;
  app.prompted.add(c.id);
  openSeaDialog();
}

async function renderSyncButton(strava) {
  const btn = $('btn-sync');
  if (app.journey.source === 'demo') {
    btn.disabled = true;
    btn.textContent = t('panel.demoMode');
    return;
  }
  btn.disabled = false;
  btn.textContent = strava.connected ? t('panel.sync') : t('strava.reconnectShort');
  btn.classList.toggle('strava', !strava.connected);
}

/** "You ran 8.2 km and rode 40 km → 482 km closer to Istanbul" */
function syncLine(before, after, newIds) {
  const sum = syncSummary(before, after, newIds);
  if (!sum.parts.length) return newIds.length ? t('sync.nothingCounts', { n: newIds.length }) : t('sync.updated');
  const verb = { run: 'sync.ran', ride: 'sync.rode', swim: 'sync.swam' };
  const list = sum.parts.map((p) => t(verb[p.group], { km: formatDistance(p.km) }));
  const did = list.length > 1 ? `${list.slice(0, -1).join(', ')} ${t('sync.and')} ${list[list.length - 1]}` : list[0];
  if (after.finished) return t('sync.lineFinished', { did });
  if (sum.gainedKm <= 0) return t('sync.lineHarbour', { did });
  const newStops = after.visited.length - before.visited.length;
  if (newStops > 1) {
    const last = after.legs.find((l) => l.to.id === after.visited[after.visited.length - 1])?.to;
    return t('sync.lineFar', { did, km: formatDistance(sum.gainedKm), city: last?.name ?? '' });
  }
  if (sum.arrived) return t('sync.lineArrived', { did, city: sum.target.name });
  return t('sync.line', { did, km: formatDistance(sum.gainedKm), city: sum.target?.name ?? '' });
}

/** After the player moved: moments, coast dialog, sights. */
async function afterMove() {
  await showMoments();
  maybePromptCoast();
  maybeSightsToast().catch(() => {});
}

async function doSync({ manual = false } = {}) {
  if (app.journey.source !== 'strava') return;
  if (!(await auth.isConnected())) {
    if (manual) auth.startAuth();
    else toast(t('strava.notConnected'), { action: t('strava.reconnectShort'), onAction: () => auth.startAuth(), duration: 0 });
    return;
  }
  const btn = $('btn-sync');
  btn.disabled = true;
  btn.textContent = t('panel.syncing');
  try {
    const before = app.state;
    const r = await sync(app.journey);
    if (r.status === 'skipped') {
      if (manual) {
        const min = Math.max(1, Math.ceil((r.until - Date.now()) / 60000));
        toast(t(r.reason === 'rate-limited' ? 'sync.rateLimited' : 'sync.throttled', { min }));
      }
    } else {
      await render({ animateFrom: before });
      const changes = r.added + r.updated + r.deleted;
      toast(changes ? syncLine(before, app.state, r.newIds ?? []) : t('sync.nothingNew'), { duration: 6000 });
      await afterMove();
    }
  } catch (e) {
    const key = { auth: 'sync.authLost', 'rate-limited': 'sync.rateLimitedNow', offline: 'error.offline', 'strava-down': 'sync.stravaDown', 'not-connected': 'strava.notConnected' }[e.kind] ?? 'error.generic';
    if (e.kind !== 'auth' && e.kind !== 'rate-limited' && e.kind !== 'offline' && e.kind !== 'strava-down') console.error(e);
    if (e.kind === 'auth') {
      await render();
      toast(t(key), { action: t('strava.reconnectShort'), onAction: () => auth.startAuth(), duration: 0, tone: 'warn' });
    } else {
      toast(t(key), { tone: 'warn' });
    }
  } finally {
    await renderSyncButton({ connected: await auth.isConnected() });
  }
}

function setupTabs() {
  const tabs = [...document.querySelectorAll('.tabbar [role=tab]')];
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      for (const other of tabs) {
        const on = other === tab;
        other.setAttribute('aria-selected', String(on));
        $(`view-${other.dataset.view}`).hidden = !on;
      }
      if (tab.dataset.view === 'map') app.map.invalidateSize();
    });
  }
}

const REDIRECT_ERRORS = { denied: 'strava.denied', 'scope-missing': 'strava.scopeMissing', 'state-mismatch': 'strava.stateMismatch', offline: 'error.offline' };

async function main() {
  await loadLanguage('en');
  translateDom();
  let achievementsFile;
  [app.route, app.land, app.greetings, app.seas, achievementsFile] = await Promise.all([
    loadJSON(`data/routes/${CONFIG.defaultRoute}.json`),
    loadJSON('data/land-110m.geojson'),
    loadJSON('data/greetings.json'),
    loadJSON('data/seas.json'),
    loadJSON('data/achievements.json'),
  ]);
  app.achievementDefs = achievementsFile.achievements;

  // Returning from Strava's consent page?
  const redirect = await auth.handleRedirect();
  let justConnected = false;
  if (redirect?.ok) {
    justConnected = true;
    const pending = await db.getMeta('pendingJourney');
    if (pending) {
      await createJourney(pending);
      await db.deleteMeta('pendingJourney');
    }
  } else if (redirect?.error) {
    toast(t(REDIRECT_ERRORS[redirect.error] ?? 'strava.connectFailed'), { duration: 0, tone: 'warn' });
  }

  app.journey = await db.getCurrentJourney();
  while (!app.journey) {
    const history = await db.getAllActivities();
    const choice = await runOnboarding($('onboarding'), { route: app.route, land: app.land, history, stravaAvailable: auth.isConfigured() });
    if (choice.source === 'strava') {
      await db.setMeta('pendingJourney', choice);
      await auth.startAuth(); // navigates away
      return;
    }
    app.journey = await createJourney(choice);
  }

  app.map = createMap($('map'), { land: app.land });
  $('btn-center').addEventListener('click', () => app.map.flyTo(app.player.getLatLng(), Math.max(app.map.getZoom(), 4), { animate: !reduceMotion(), duration: 1.2 }));
  $('btn-world').addEventListener('click', () => fitWorld(app.map));
  $('btn-sync').addEventListener('click', () => doSync({ manual: true }));
  $('btn-sights').addEventListener('click', () => openSightsList());
  $('btn-replay').addEventListener('click', () => startReplay());
  $('btn-replay-stop').addEventListener('click', () => app.replaying?.stop());
  fitWorld(app.map);
  setupTabs();
  await render();
  await afterMove();

  if (justConnected) toast(t('strava.connectedToast'));
  if (await db.getMeta('needsReconnect')) {
    toast(t('sync.authLost'), { action: t('strava.reconnectShort'), onAction: () => auth.startAuth(), duration: 0, tone: 'warn' });
  } else {
    await doSync(); // sync on app open (throttled to once per 10 minutes)
  }
}

main().catch((err) => {
  console.error(err);
  toast(t('error.generic'), { duration: 0, tone: 'warn' });
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e)));
}
