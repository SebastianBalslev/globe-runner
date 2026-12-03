// Bottom panel on the map.
import { t } from '../core/i18n.js';
import { formatDistance, formatPercent, flag, localTime } from '../core/format.js';
import { isDaytime } from '../core/time.js';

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

/** Time zone at the player's position: the nearer stop of the current leg. */
export function positionTz(state) {
  if (state.finished) return state.legs[0].from.tz;
  const leg = state.legs[state.position.legIndex];
  const near = state.position.kmInLeg > leg.km / 2 ? leg.to : leg.from;
  return near.tz;
}

export function renderPanel(state, { units = 'km', onSea, onSeaFacts } = {}) {
  const tz = positionTz(state);
  const lt = $('local-time');
  if (lt && tz) {
    const day = isDaytime(tz);
    lt.textContent = `${day ? '☀️' : '🌙'} ${t('panel.localTime', { time: localTime(tz) })}`;
    lt.setAttribute('aria-label', t(day ? 'panel.localDay' : 'panel.localNight', { time: localTime(tz) }));
  }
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
    seaRow.classList.toggle('awaiting', !c.mode);
    const where = document.createElement('span');
    where.className = 'sea-where';
    const mode = c.mode ? t(c.mode === 'ferry' ? 'panel.byFerry' : 'panel.bySwim') : t('panel.awaitingChoice');
    where.textContent = `${t('panel.atSea', { sea: c.name })} · ${formatDistance(c.remainingKm, units)} · ${mode}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small';
    btn.id = 'btn-sea';
    const other = c.mode === 'ferry' ? 'swim' : 'ferry';
    btn.textContent = c.mode ? t('panel.switchTo', { mode: t(`mode.${other}`) }) : t('panel.choose');
    btn.addEventListener('click', () => onSea?.());
    const info = document.createElement('button');
    info.type = 'button';
    info.className = 'icon-btn';
    info.id = 'btn-sea-facts';
    info.textContent = 'ⓘ';
    info.setAttribute('aria-label', t('seaFacts.open', { sea: c.name }));
    info.addEventListener('click', () => onSeaFacts?.());
    const kids = [where, info, btn];
    const waiting = state.harbour.filter((x) => x.crossing === c.id).reduce((sum, x) => sum + x.realKm, 0);
    if (waiting > 0) {
      const hb = document.createElement('span');
      hb.className = 'sea-harbour';
      hb.textContent = t('panel.harbour', { km: formatDistance(waiting, units) });
      kids.push(hb);
    }
    seaRow.replaceChildren(...kids);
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
