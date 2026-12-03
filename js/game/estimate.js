// Estimates for the scale picker: how long would the journey take at a
// given weekly volume? Information only – the player decides.
import { eligibility, multiplier } from './rules.js';

const DAY = 86400000;

/**
 * Average real km per week and sport group over the last `weeks` weeks,
 * counting only sports that are switched on in `settings`.
 */
export function weeklyFromHistory(activities, settings, now = new Date(), weeks = 8) {
  const from = now.getTime() - weeks * 7 * DAY;
  const out = { run: 0, ride: 0, swim: 0, count: 0 };
  for (const a of activities ?? []) {
    if (a.deleted) continue;
    const t = Date.parse(a.start_date ?? a.start_date_local);
    if (!(t >= from && t <= now.getTime())) continue;
    const { group, reason } = eligibility(a.sport_type, { ...settings, countCycling: true });
    if (!group || reason) continue;
    out[group] += (a.distance ?? 0) / 1000;
    out.count += 1;
  }
  out.run /= weeks;
  out.ride /= weeks;
  out.swim /= weeks;
  return out;
}

/**
 * @param {{landKm:number, seaKm:number}} route  from buildLegs()
 * @param {{run:number, ride:number, swim:number}} weekly  real km per week
 * @param {object} settings  {scale, ferryFactor, countCycling, seaDefault}
 * @returns {{weeks:number, landWeeks:number, seaWeeks:number, seaMode:'ferry'|'swim'}}
 */
export function estimateWeeks(route, weekly, settings) {
  const seaMode = settings.seaDefault === 'swim' ? 'swim' : 'ferry'; // "ask" is estimated as ferry
  const rate = (legMode) =>
    ['run', 'ride', 'swim'].reduce((sum, g) => {
      if (g === 'ride' && !settings.countCycling) return sum;
      return sum + (weekly[g] || 0) * multiplier(g, legMode, settings);
    }, 0);
  const landRate = rate('land');
  const seaRate = rate(seaMode);
  const landWeeks = route.landKm > 0 ? route.landKm / landRate : 0;
  const seaWeeks = route.seaKm > 0 ? route.seaKm / seaRate : 0;
  return { weeks: landWeeks + seaWeeks, landWeeks, seaWeeks, seaMode };
}

/** Human duration as an i18n key + value: about N weeks / months / years. */
export function durationParts(weeks) {
  const d = durationPartsRaw(weeks);
  return d.n === 1 ? { key: d.key.replace(/s$/, ''), n: 1 } : d;
}

function durationPartsRaw(weeks) {
  if (!Number.isFinite(weeks) || weeks <= 0) return { key: weeks <= 0 ? 'duration.now' : 'duration.never', n: 0 };
  if (weeks < 1) return { key: 'duration.days', n: Math.max(1, Math.round(weeks * 7)) };
  if (weeks < 9) return { key: 'duration.weeks', n: Math.round(weeks) };
  const months = weeks / 4.345;
  if (months < 24) return { key: 'duration.months', n: Math.round(months) };
  return { key: 'duration.years', n: Math.round(weeks / 52.18) };
}

/** Weeks to cross the rest of a sea crossing by ferry and by swimming. */
export function crossingEstimate(remainingKm, weekly, settings) {
  const ferryRate = ['run', 'ride'].reduce((x, g) => (g === 'ride' && !settings.countCycling ? x : x + (weekly[g] || 0) * multiplier(g, 'ferry', settings)), 0);
  const swimRate = (weekly.swim || 0) * multiplier('swim', 'swim', settings);
  return { ferryWeeks: remainingKm / ferryRate, swimWeeks: remainingKm / swimRate };
}
