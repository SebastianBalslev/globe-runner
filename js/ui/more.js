// "More" tab: journey info, Strava connection, data controls.
import { t } from '../core/i18n.js';
import { formatDate, flag } from '../core/format.js';
import * as db from '../storage/db.js';
import { h, confirmDialog, radioCards } from './dom.js';
import { SCALES } from '../game/scales.js';
import { CONFIG } from '../config.js';
import { connectButton } from './strava-brand.js';

/** Dialog to pick a new scale; resolves the scale id or null. */
function scaleDialog(currentId) {
  return new Promise((resolve) => {
    let picked = currentId;
    const ok = h('button', { class: 'btn', value: 'ok' }, t('more.changeScaleOk'));
    const cancel = h('button', { class: 'btn ghost', value: 'cancel' }, t('common.cancel'));
    const cards = radioCards('scale-change', SCALES.map((sc) => ({ value: sc.id, title: `${t(`scale.${sc.id}.name`)} ${t(`scale.${sc.id}.ratio`)}`, text: t(`scale.${sc.id}.blurb`) })), currentId, (v) => (picked = v));
    const dlg = h('dialog', { class: 'dialog paper scale-dialog' }, h('form', { method: 'dialog' },
      h('h2', { class: 'dialog-title' }, t('more.changeScale')), h('p', { class: 'muted small' }, t('more.changeScaleText')), cards, h('div', { class: 'dialog-actions' }, cancel, ok)));
    document.body.append(dlg);
    dlg.addEventListener('close', () => {
      resolve(dlg.returnValue === 'ok' && picked !== currentId ? picked : null);
      dlg.remove();
    });
    dlg.showModal();
  });
}

/** Completed journeys with their choices and how long they took. */
function hallSection(journeys) {
  const done = journeys.filter((j) => j.status === 'finished').sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)));
  const seaKey = { ferry: 'onboarding.summary.seaFerry', swim: 'onboarding.summary.seaSwim', ask: 'onboarding.summary.seaAsk' };
  return h('section', { class: 'card-section paper' },
    h('h2', {}, '🏆 ', t('hall.title')),
    done.length
      ? h('ul', { class: 'hall' }, ...done.map((j) => {
        const s = j.settings;
        const sum = j.summary ?? {};
        const scales = [s.scaleId, ...(j.scaleHistory ?? []).map((x) => x.toId)];
        const scaleText = (j.scaleHistory?.length ? [j.scaleHistory[0].fromId, ...j.scaleHistory.map((x) => x.toId)] : scales.slice(0, 1)).map((id) => t(`scale.${id}.name`)).join(' → ');
        return h('li', {},
          h('strong', {}, `${flag(sum.startIso)} ${sum.startName ?? s.startStopId}`),
          h('span', {}, t('hall.line', { start: '', direction: t(s.direction === 'east' ? 'onboarding.direction.east' : 'onboarding.direction.west'), scale: scaleText, cycling: t(s.countCycling ? 'more.yes' : 'more.no'), sea: t(seaKey[s.seaDefault]) }).trim()),
          h('span', { class: 'muted small' }, t('hall.took', { days: sum.days ?? '?', date: formatDate(j.finishedAt) })));
      }))
      : h('p', { class: 'muted' }, t('hall.empty')));
}

export function renderMore(view, { state, journey, journeys = [], strava, onScale }) {
  const s = state.settings;
  const start = state.legs[0].from;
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
    if (strava.connected) await strava.disconnect().catch(() => {});
    await db.deleteEverything();
    location.reload();
  });

  const stravaSection = h('section', { class: 'card-section paper' }, h('h2', {}, t('strava.title')));
  if (journey.source === 'strava') {
    if (strava.connected) {
      const disc = h('button', { class: 'btn ghost', type: 'button' }, t('strava.disconnect'));
      disc.addEventListener('click', async () => {
        if (!(await confirmDialog(t('strava.disconnectConfirm'), t('strava.disconnect')))) return;
        await strava.disconnect();
        location.reload();
      });
      stravaSection.append(
        h('p', {}, '✅ ', t('strava.connected')),
        strava.lastSyncAt ? h('p', { class: 'muted' }, t('strava.lastSync', { date: formatDate(strava.lastSyncAt), time: new Date(strava.lastSyncAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) })) : null,
        disc);
    } else {
      const re = connectButton(t('strava.reconnect'));
      re.addEventListener('click', strava.connect);
      stravaSection.append(h('p', {}, t('strava.notConnected')), re);
    }
  } else {
    stravaSection.append(h('p', { class: 'muted' }, t('strava.demoJourney')));
  }
  stravaSection.append(h('p', { class: 'powered' }, CONFIG.stravaBrandAssets
    ? h('img', { src: 'icons/strava/api_logo_pwrdBy_strava_horiz_orange.svg', alt: 'Powered by Strava', class: 'powered-logo' })
    : h('span', { class: 'powered-text' }, 'Powered by Strava')));

  view.replaceChildren(
    h('h1', {}, t('nav.more')),
    h('section', { class: 'card-section paper' },
      h('h2', {}, t('more.journey')),
      h('p', {}, t('more.route', { start: `${flag(start.iso)} ${start.name}`, direction: t(s.direction === 'east' ? 'onboarding.direction.east' : 'onboarding.direction.west') })),
      h('p', {}, `${t(`scale.${s.scaleId}.name`)} ${t(`scale.${s.scaleId}.ratio`)} · ${t({ ferry: 'onboarding.summary.seaFerry', swim: 'onboarding.summary.seaSwim', ask: 'onboarding.summary.seaAsk' }[s.seaDefault])}`),
      h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
        const id = await scaleDialog(s.scaleId);
        if (id) onScale?.(id);
      } }, t('more.changeScale')),
      journey.scaleHistory?.length ? h('p', { class: 'muted small' }, journey.scaleHistory.map((x) => t('more.scaleChange', { from: t(`scale.${x.fromId}.name`), to: t(`scale.${x.toId}.name`), date: formatDate(x.at) })).join(' · ')) : null,
      h('p', {}, '🔒 ', t('more.cyclingLocked', { value: t(s.countCycling ? 'more.yes' : 'more.no') })),
      h('p', { class: 'muted' }, t('more.started', { date: formatDate(journey.createdAt) }), ' · ', t(`onboarding.summary.source.${journey.source}`)),
      newBtn),
    stravaSection,
    hallSection(journeys),
    h('section', { class: 'card-section paper' }, h('h2', {}, t('more.yourData')), h('p', { class: 'muted' }, t('more.dataText')), delBtn),
  );
}
