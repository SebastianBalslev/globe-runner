// Sea legs UI: the coast dialog (ferry or swim?) and switching mid-crossing.
import { t } from '../core/i18n.js';
import { formatDistance, flag } from '../core/format.js';
import { weeklyFromHistory, crossingEstimate, durationParts } from '../game/estimate.js';
import { multiplier } from '../game/rules.js';
import { h } from './dom.js';

const MODE_ICON = { ferry: '⛴️', swim: '🏊' };

function duration(weeks) {
  const d = durationParts(weeks);
  return t(d.key, { n: d.n });
}

/** Harbour km waiting at this crossing, per sport group. */
export function harbourAt(state, crossingId) {
  const out = { run: 0, ride: 0, swim: 0, total: 0 };
  for (const x of state.harbour) {
    if (x.crossing !== crossingId) continue;
    out[x.group] += x.realKm;
    out.total += x.realKm;
  }
  return out;
}

/** Estimates for the rest of the current crossing, based on the last 8 weeks. */
export function crossingInfo(state, activities, now = new Date()) {
  const c = state.currentCrossing;
  const weekly = weeklyFromHistory(activities, state.settings, now, 8);
  const est = crossingEstimate(c.remainingKm, weekly, state.settings);
  return { crossing: c, weekly, est, harbour: harbourAt(state, c.id) };
}

/** One option card inside the dialog. */
function option(mode, info, state, current) {
  const weeks = mode === 'ferry' ? info.est.ferryWeeks : info.est.swimWeeks;
  const harbourKm = mode === 'ferry' ? info.harbour.run + (state.settings.countCycling ? info.harbour.ride : 0) : info.harbour.swim;
  const coveredKm = mode === 'ferry'
    ? ['run', 'ride'].reduce((x, g) => x + (g === 'ride' && !state.settings.countCycling ? 0 : info.harbour[g] * multiplier(g, 'ferry', state.settings)), 0)
    : info.harbour.swim * multiplier('swim', 'swim', state.settings);
  const instant = coveredKm >= info.crossing.remainingKm;
  const lines = [h('span', { class: 'sea-opt-est' }, instant ? t('seaDialog.instant') : Number.isFinite(weeks) ? t('seaDialog.estimate', { duration: duration(weeks) }) : t(mode === 'ferry' ? 'seaDialog.ferryNever' : 'seaDialog.swimNever'))];
  lines.push(h('span', { class: 'sea-opt-rule' }, t(mode === 'ferry' ? 'seaDialog.ferryRule' : 'seaDialog.swimRule', { factor: state.settings.ferryFactor })));
  if (harbourKm > 0) lines.push(h('span', { class: 'sea-opt-harbour' }, t('seaDialog.harbourUse', { km: formatDistance(harbourKm) })));
  return h('button', { type: 'submit', value: mode, class: `sea-opt${current === mode ? ' current' : ''}`, 'aria-pressed': current === mode ? 'true' : null },
    h('span', { class: 'sea-opt-icon', 'aria-hidden': 'true' }, MODE_ICON[mode]),
    h('span', { class: 'sea-opt-body' }, h('strong', {}, t(`mode.${mode}`)), ...lines));
}

/**
 * Coast dialog / switch dialog. Resolves 'ferry' | 'swim' | null (decide later / cancel).
 * When the crossing already has a mode, only the other mode is offered (a switch).
 */
export function seaDialog(state, activities) {
  const info = crossingInfo(state, activities);
  const c = info.crossing;
  const current = c.mode;
  return new Promise((resolve) => {
    const title = current ? t('seaDialog.switchTitle', { sea: c.name }) : t('seaDialog.title', { country: `${flag(c.from.iso)} ${c.from.country ?? c.from.name}` });
    const intro = current
      ? t('seaDialog.switchText', { done: formatDistance(c.doneKm), left: formatDistance(c.remainingKm) })
      : t('seaDialog.text', { sea: c.name, km: formatDistance(c.remainingKm), to: `${flag(c.to.iso)} ${c.to.name}` });
    const modes = current ? [current === 'ferry' ? 'swim' : 'ferry'] : ['ferry', 'swim'];
    const later = h('button', { type: 'submit', value: 'later', class: 'btn ghost' }, current ? t('common.cancel') : t('seaDialog.later'));
    const parts = [
      h('h2', { class: 'dialog-title', id: 'sea-dlg-title' }, current ? '' : '🌊 ', title),
      h('p', {}, intro),
    ];
    if (!current && info.harbour.total > 0) parts.push(h('p', { class: 'note' }, t('seaDialog.harbourWaiting', { km: formatDistance(info.harbour.total) })));
    parts.push(h('div', { class: 'sea-opts' }, ...modes.map((m) => option(m, info, state, current))));
    parts.push(h('p', { class: 'muted small' }, t(info.weekly.count ? 'seaDialog.basis' : 'seaDialog.noHistory')));
    if (!current) parts.push(h('p', { class: 'muted small' }, t('seaDialog.canSwitch')));
    parts.push(h('div', { class: 'dialog-actions' }, later));
    const dlg = h('dialog', { class: 'dialog paper sea-dialog', 'aria-labelledby': 'sea-dlg-title' }, h('form', { method: 'dialog' }, ...parts));
    document.body.append(dlg);
    dlg.addEventListener('close', () => {
      const v = dlg.returnValue;
      dlg.remove();
      resolve(v === 'ferry' || v === 'swim' ? v : null);
    });
    dlg.showModal();
    later.focus();
  });
}

/** Record a mode choice on the journey (pure; returns a new journey object). */
export function withChoice(journey, crossingId, mode, now = new Date()) {
  return { ...journey, legChoices: [...(journey.legChoices ?? []), { legId: crossingId, mode, changedAt: now.toISOString() }] };
}

/** Sea statistics block for the Stats tab. */
export function renderSeaStats(container, state) {
  const s = state.sea;
  const total = Object.keys(state.crossings).length;
  const row = (label, value) => h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label));
  const list = h('ul', { class: 'sea-list' });
  for (const c of Object.values(state.crossings)) {
    const done = s.byCrossing[c.id];
    const planned = state.modes[c.id];
    const icon = done === 'mixed' ? '⛴️🏊' : done ? MODE_ICON[done] : planned ? MODE_ICON[planned] : '·';
    const status = done ? t(`seaStats.status.${done}`) : state.currentCrossing?.id === c.id ? t('seaStats.status.now') : t('seaStats.status.ahead');
    list.append(h('li', { class: done ? 'done' : '' },
      h('span', { 'aria-hidden': 'true', class: 'sea-icon' }, icon),
      h('span', { class: 'sea-name' }, c.name, h('small', {}, ` · ${formatDistance(c.km)}`)),
      h('span', { class: 'sea-status' }, status)));
  }
  container.replaceChildren(
    h('h2', {}, t('seaStats.title')),
    h('div', { class: 'stat-grid' },
      row(t('seaStats.crossed'), `${s.crossed} / ${total}`),
      row(t('seaStats.ferried'), String(s.ferried)),
      row(t('seaStats.swum'), String(s.swum)),
      row(t('seaStats.mixed'), String(s.mixed)),
      row(t('seaStats.swimKm'), formatDistance(s.swimRealKm))),
    list,
  );
}
