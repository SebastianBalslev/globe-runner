// App bootstrap. Phase 1: shows a demo journey on the world map.
import { CONFIG } from './config.js';
import { loadLanguage, t, translateDom } from './core/i18n.js';
import { formatDistance, formatPercent, formatDate, flag } from './core/format.js';
import { computeJourney } from './game/engine.js';
import { generateDemoActivities } from './game/demo.js';
import { createMap, fitWorld } from './map/map.js';
import { drawJourney, drawPlayer } from './map/layers.js';
import * as db from './storage/db.js';
import { runOnboarding } from './ui/onboarding.js';
import { h, confirmDialog } from './ui/dom.js';

const $ = (id) => document.getElementById(id);
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

async function loadJSON(path) {
  const res = await fetch(new URL(`../${path}`, import.meta.url));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

function weekTotals(state) {
  const now = new Date();
  const monday = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const from = monday.toISOString().slice(0, 10);
  const out = { run: 0, ride: 0, swim: 0 };
  for (const a of state.activities) {
    if (String(a.date).slice(0, 10) >= from && a.group && a.countedRealKm > 0) out[a.group] += a.countedRealKm;
  }
  return out;
}

function renderPanel(state) {
  const units = 'km';
  if (state.finished) {
    $('next-name').textContent = t('panel.finished', { city: state.legs[0].from.name });
    $('next-km').textContent = '';
  } else {
    const target = state.nextCity ?? { stop: state.nextStop, km: state.nextStopKm };
    $('next-name').textContent = `${flag(target.stop.iso)} ${target.stop.name}`;
    $('next-km').textContent = t('panel.toGo', { km: formatDistance(target.km, units) });
  }

  const seaRow = $('sea-row');
  if (state.currentCrossing) {
    const c = state.currentCrossing;
    seaRow.hidden = false;
    seaRow.textContent = '';
    const where = document.createElement('span');
    where.textContent = `${t('panel.atSea', { sea: c.name })} · ${formatDistance(c.remainingKm, units)}`;
    const mode = document.createElement('strong');
    mode.textContent = c.mode ? t(c.mode === 'ferry' ? 'panel.byFerry' : 'panel.bySwim') : t('panel.awaitingChoice');
    seaRow.append(where, mode);
  } else {
    seaRow.hidden = true;
  }

  const pct = state.progress;
  $('progress-bar').style.width = `${(pct * 100).toFixed(2)}%`;
  $('progress').setAttribute('aria-valuenow', (pct * 100).toFixed(1));
  $('progress').setAttribute('aria-label', t('panel.ofJourney', { pct: formatPercent(pct) }));
  $('progress-text').textContent = `${t('panel.ofJourney', { pct: formatPercent(pct) })} · ${formatDistance(state.traveledKm, units)} / ${formatDistance(state.totalKm, units)}`;
  const s = state.settings;
  $('journey-meta').textContent = `${t(`scale.${s.scaleId}.name`)} ${t(`scale.${s.scaleId}.ratio`)}`;

  const week = weekTotals(state);
  const icons = { run: '🏃', ride: '🚴', swim: '🏊' };
  $('week').replaceChildren(
    ...Object.entries(week)
      .filter(([g]) => g !== 'ride' || s.countCycling)
      .map(([g, km]) => {
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.dataset.sport = g;
        chip.textContent = `${icons[g]} ${formatDistance(km, units)}`;
        chip.setAttribute('aria-label', `${t(`sport.${g}`)} ${t('panel.thisWeek')}: ${formatDistance(km, units)}`);
        return chip;
      }),
  );
}

function setupTabs(map) {
  const tabs = [...document.querySelectorAll('.tabbar [role=tab]')];
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      for (const other of tabs) {
        const on = other === tab;
        other.setAttribute('aria-selected', String(on));
        $(`view-${other.dataset.view}`).hidden = !on;
      }
      if (tab.dataset.view === 'map') map.invalidateSize();
    });
  }
}

async function createJourney({ settings, source }) {
  const now = new Date();
  const journey = {
    id: `j-${now.getTime()}`,
    createdAt: now.toISOString(),
    status: 'active',
    source,
    settings,
    legChoices: [],
    scaleHistory: [],
  };
  if (source === 'demo') {
    const demo = generateDemoActivities({ endDate: now, months: 6, seed: 42 });
    await db.clearActivities();
    await db.putActivities(demo.map(db.minimalActivity));
    // Demo journeys start with the demo data, so there is something to see
    journey.settings = { ...settings, startDate: demo[0].start_date_local.slice(0, 10) };
  }
  await db.putJourney(journey);
  await db.setMeta('currentJourneyId', journey.id);
  return journey;
}

function renderMore(state, journey) {
  const s = state.settings;
  const start = state.legs[0].from;
  const view = $('view-more');
  const newBtn = h('button', { class: 'btn ghost', type: 'button' }, t('more.newJourney'));
  const delBtn = h('button', { class: 'btn danger', type: 'button' }, t('more.deleteAll'));
  newBtn.addEventListener('click', async () => {
    if (!(await confirmDialog(t('more.newJourneyConfirm'), t('more.newJourney')))) return;
    await db.putJourney({ ...journey, status: 'abandoned', abandonedAt: new Date().toISOString() });
    await db.deleteMeta('currentJourneyId');
    if (journey.source === 'demo') await db.clearActivities();
    location.reload();
  });
  delBtn.addEventListener('click', async () => {
    if (!(await confirmDialog(t('more.deleteAllConfirm'), t('more.deleteAll')))) return;
    await db.deleteEverything();
    location.reload();
  });
  view.replaceChildren(
    h('h1', {}, t('nav.more')),
    h('section', { class: 'card-section paper' },
      h('h2', {}, t('more.journey')),
      h('p', {}, t('more.route', { start: `${flag(start.iso)} ${start.name}`, direction: t(s.direction === 'east' ? 'onboarding.direction.east' : 'onboarding.direction.west') })),
      h('p', {}, `${t(`scale.${s.scaleId}.name`)} ${t(`scale.${s.scaleId}.ratio`)} · ${t({ ferry: 'onboarding.summary.seaFerry', swim: 'onboarding.summary.seaSwim', ask: 'onboarding.summary.seaAsk' }[s.seaDefault])}`),
      h('p', {}, '🔒 ', t('more.cyclingLocked', { value: t(s.countCycling ? 'more.yes' : 'more.no') })),
      h('p', { class: 'muted' }, t('more.started', { date: formatDate(journey.createdAt) }), ' · ', t(`onboarding.summary.source.${journey.source}`)),
      newBtn),
    h('section', { class: 'card-section paper' }, delBtn),
  );
}

async function main() {
  await loadLanguage('en');
  translateDom();

  const [route, land] = await Promise.all([loadJSON(`data/routes/${CONFIG.defaultRoute}.json`), loadJSON('data/land-110m.geojson')]);

  let journey = await db.getCurrentJourney();
  if (!journey) {
    const history = await db.getAllActivities();
    const choice = await runOnboarding($('onboarding'), { route, land, history, stravaAvailable: !!(CONFIG.strava.clientId && CONFIG.workerUrl) });
    journey = await createJourney(choice);
  }

  const activities = await db.getAllActivities();
  const state = computeJourney(activities, journey.settings, journey.legChoices, route);
  window.__journey = state; // handy for debugging in the console

  const map = createMap($('map'), { land });
  drawJourney(map, state);
  const player = drawPlayer(map, state, t('map.you'));

  const centerOnMe = () => map.flyTo(player.getLatLng(), Math.max(map.getZoom(), 4), { animate: !reduceMotion(), duration: 1.2 });
  $('btn-center').addEventListener('click', centerOnMe);
  $('btn-world').addEventListener('click', () => fitWorld(map));
  fitWorld(map);

  renderPanel(state);
  renderMore(state, journey);
  setupTabs(map);
}

main().catch((err) => {
  console.error(err);
  const p = document.createElement('p');
  p.className = 'page';
  p.textContent = t('error.generic');
  document.body.prepend(p);
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e)));
}
