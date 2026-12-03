// Bottom panel on the map.
import { t } from '../core/i18n.js';
import { formatDistance, formatPercent, flag } from '../core/format.js';

const $ = (id) => document.getElementById(id);

export function weekTotals(state, now = new Date()) {
  const monday = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const from = monday.toISOString().slice(0, 10);
  const out = { run: 0, ride: 0, swim: 0 };
  for (const a of state.activities) {
    if (String(a.date).slice(0, 10) >= from && a.group && a.countedRealKm > 0) out[a.group] += a.countedRealKm;
  }
  return out;
}

export function renderPanel(state, units = 'km') {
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
    const where = document.createElement('span');
    where.textContent = `${t('panel.atSea', { sea: c.name })} · ${formatDistance(c.remainingKm, units)}`;
    const mode = document.createElement('strong');
    mode.textContent = c.mode ? t(c.mode === 'ferry' ? 'panel.byFerry' : 'panel.bySwim') : t('panel.awaitingChoice');
    seaRow.replaceChildren(where, mode);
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
      .filter(([g]) => (g !== 'ride' || s.countCycling) && (g !== 'swim' || s.seaDefault !== 'ferry'))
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
