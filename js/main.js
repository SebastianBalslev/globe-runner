// App bootstrap: onboarding → journey → map, panel, log; Strava login and sync.
import { CONFIG } from './config.js';
import { loadLanguage, t, translateDom } from './core/i18n.js';
import { computeJourney } from './game/engine.js';
import { generateDemoActivities } from './game/demo.js';
import { createMap, fitWorld } from './map/map.js';
import { drawJourney, drawPlayer } from './map/layers.js';
import * as db from './storage/db.js';
import * as auth from './strava/auth.js';
import { sync } from './strava/sync.js';
import { runOnboarding } from './ui/onboarding.js';
import { renderPanel } from './ui/panel.js';
import { renderActivityLog } from './ui/activity-log.js';
import { renderMore } from './ui/more.js';
import { toast } from './ui/toast.js';
import { seaDialog, withChoice, renderSeaStats } from './ui/sea.js';

const $ = (id) => document.getElementById(id);
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const app = { route: null, land: null, journey: null, state: null, acts: [], map: null, layers: null, player: null, prompted: new Set() };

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

async function render() {
  const acts = await journeyActivities();
  app.acts = acts;
  app.state = computeJourney(acts, app.journey.settings, app.journey.legChoices, app.route);
  window.__journey = app.state; // handy for debugging in the console
  app.layers?.remove();
  app.player?.remove();
  app.layers = drawJourney(app.map, app.state, { onCrossingClick: (c) => app.state.currentCrossing?.id === c.id && openSeaDialog() });
  app.player = drawPlayer(app.map, app.state, t('map.you'));
  renderPanel(app.state, { onSea: openSeaDialog });
  renderSeaStats($('sea-stats'), app.state);
  renderActivityLog($('activity-log'), app.state);
  const strava = {
    connected: await auth.isConnected(),
    lastSyncAt: await db.getMeta('lastSyncAt'),
    connect: () => auth.startAuth(),
    disconnect: () => auth.disconnect(),
  };
  renderMore($('view-more'), { state: app.state, journey: app.journey, strava });
  await renderSyncButton(strava);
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
      await render();
      maybePromptCoast();
      const gained = app.state.traveledKm - before.traveledKm;
      const changes = r.added + r.updated + r.deleted;
      toast(changes ? t('sync.done', { n: r.added, km: Math.round(gained).toLocaleString('en-GB') }) : t('sync.nothingNew'));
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
  [app.route, app.land] = await Promise.all([loadJSON(`data/routes/${CONFIG.defaultRoute}.json`), loadJSON('data/land-110m.geojson')]);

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
  fitWorld(app.map);
  setupTabs();
  await render();

  maybePromptCoast();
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
