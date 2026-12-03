// "More" tab: journey info, Strava connection, data controls.
import { t } from '../core/i18n.js';
import { formatDate, flag } from '../core/format.js';
import * as db from '../storage/db.js';
import { h, confirmDialog } from './dom.js';
import { CONFIG } from '../config.js';
import { connectButton } from './strava-brand.js';

export function renderMore(view, { state, journey, strava }) {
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
      h('p', {}, '🔒 ', t('more.cyclingLocked', { value: t(s.countCycling ? 'more.yes' : 'more.no') })),
      h('p', { class: 'muted' }, t('more.started', { date: formatDate(journey.createdAt) }), ' · ', t(`onboarding.summary.source.${journey.source}`)),
      newBtn),
    stravaSection,
    h('section', { class: 'card-section paper' }, h('h2', {}, t('more.yourData')), h('p', { class: 'muted' }, t('more.dataText')), delBtn),
  );
}
