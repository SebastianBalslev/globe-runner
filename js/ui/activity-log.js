// Activity log: every activity, with what it did on the journey.
// Activities that don't count are shown greyed out with the reason.
import { t } from '../core/i18n.js';
import { formatDistance, formatDate } from '../core/format.js';
import { h } from './dom.js';

const ICON = { Run: '🏃', TrailRun: '🏃', VirtualRun: '🏃', Ride: '🚴', GravelRide: '🚴', MountainBikeRide: '🚵', VirtualRide: '🚴', Swim: '🏊', Walk: '🚶', Hike: '🥾', EBikeRide: '🚲' };
const PAGE = 50;
const sportLabel = (type) => { const l = t(`sportType.${type}`); return l.startsWith('sportType.') ? type : l; };

export function renderActivityLog(container, state, { units = 'km' } = {}) {
  const items = state.activities.filter((a) => a.reason !== 'before-start');
  let shown = 0;
  const list = h('ol', { class: 'log' });
  const more = h('button', { class: 'btn ghost', type: 'button' }, t('log.showMore'));
  const addPage = () => {
    for (const a of items.slice(shown, shown + PAGE)) list.append(row(a, units));
    shown += PAGE;
    more.hidden = shown >= items.length;
  };
  more.addEventListener('click', addPage);
  addPage();
  container.replaceChildren(
    h('h2', {}, t('log.title')),
    items.length ? list : h('p', { class: 'muted' }, t('log.empty')),
    more,
  );
}

function row(a, units) {
  const counted = a.countedRealKm > 0;
  const grey = !counted && a.harbourKm <= 0;
  let detail;
  if (a.harbourKm > 0) detail = t('log.harbour', { km: formatDistance(a.harbourKm, units) });
  else if (counted && a.unusedKm > 0) detail = `${t('log.mapKm', { km: formatDistance(a.gameKm, units) })} · ${t(`reason.${a.reason}`)} (${formatDistance(a.unusedKm, units)})`;
  else if (counted) detail = t('log.mapKm', { km: formatDistance(a.gameKm, units) });
  else detail = t(`reason.${a.reason ?? 'not-on-land'}`);

  const link = a.demo
    ? h('span', { class: 'muted small' }, t('log.demo'))
    : h('a', { class: 'strava-link', href: `https://www.strava.com/activities/${a.id}`, target: '_blank', rel: 'noopener' }, t('log.viewOnStrava'));
  return h('li', { class: `log-row${grey ? ' grey' : ''}` },
    h('span', { class: 'log-icon', 'aria-hidden': 'true' }, ICON[a.sportType] ?? '•'),
    h('span', { class: 'log-main' },
      h('span', { class: 'log-title' }, `${sportLabel(a.sportType)} · ${formatDistance(a.realKm, units)}`),
      h('span', { class: 'log-sub' }, `${formatDate(a.date)} · ${detail}`)),
    link);
}
