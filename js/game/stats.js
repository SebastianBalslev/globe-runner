// Statistics, forecast and weekly goal. Pure functions of the engine state.
import { multiplier } from './rules.js';
import { weeklyFromHistory } from './estimate.js';
import { weekOf, journeyActivities, streaks } from './achievements.js';

const DAY = 86400000;
const GROUPS = ['run', 'ride', 'swim'];

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** km per sport for the last `count` weeks (oldest first). metric: 'real' | 'map'. */
export function weeklySeries(state, { count = 12, now = new Date(), metric = 'real' } = {}) {
  const thisWeek = weekOf(now.toISOString());
  const keys = Array.from({ length: count }, (_, i) => addDays(thisWeek, -7 * (count - 1 - i)));
  const rows = new Map(keys.map((k) => [k, { key: k, run: 0, ride: 0, swim: 0 }]));
  for (const a of state.activities) {
    if (!a.group) continue;
    const row = rows.get(weekOf(a.date));
    if (row) row[a.group] += metric === 'map' ? a.gameKm : a.countedRealKm + a.harbourKm;
  }
  return [...rows.values()];
}

/** km per sport for the last `count` calendar months (oldest first). */
export function monthlySeries(state, { count = 12, now = new Date(), metric = 'real' } = {}) {
  const keys = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  const rows = new Map(keys.map((k) => [k, { key: k, run: 0, ride: 0, swim: 0 }]));
  for (const a of state.activities) {
    if (!a.group) continue;
    const row = rows.get(String(a.date).slice(0, 7));
    if (row) row[a.group] += metric === 'map' ? a.gameKm : a.countedRealKm + a.harbourKm;
  }
  return [...rows.values()];
}

/** Longest activities, best week, paces and streaks. */
export function records(state, raw, now = new Date()) {
  const acts = journeyActivities(state, raw);
  const longest = {};
  for (const g of GROUPS) {
    const list = acts.filter((a) => a.group === g);
    longest[g] = list.reduce((best, a) => (!best || a.realKm > best.realKm ? a : best), null);
  }
  const weeks = new Map();
  for (const a of acts) weeks.set(weekOf(a.date), (weeks.get(weekOf(a.date)) ?? 0) + a.realKm);
  let bestWeek = null;
  for (const [week, km] of weeks) if (!bestWeek || km > bestWeek.km) bestWeek = { week, km };
  const pace = (g) => {
    const list = acts.filter((a) => a.group === g && a.movingTime > 0 && a.realKm > 0);
    const km = list.reduce((x, a) => x + a.realKm, 0);
    const sec = list.reduce((x, a) => x + a.movingTime, 0);
    return km ? { secPerKm: sec / km, kmh: km / (sec / 3600) } : null;
  };
  const days = acts.filter((a) => a.countedRealKm > 0 || a.harbourKm > 0).map((a) => String(a.date).slice(0, 10));
  const st = streaks(days, now.toISOString().slice(0, 10));
  return { longest, bestWeek, pace: { run: pace('run'), ride: pace('ride'), swim: pace('swim') }, streak: { current: st.current, best: st.best }, count: acts.length };
}

/** Share of the travelled map km: run (land), ride (land), ferry, swim. */
export function distribution(state) {
  const out = { run: 0, ride: 0, ferry: 0, swim: 0 };
  for (const a of state.activities) {
    for (const g of a.segments) {
      if (g.mode === 'land') out[a.group] += g.gameKm;
      else out[g.mode] += g.gameKm;
    }
  }
  const total = out.run + out.ride + out.ferry + out.swim;
  return { km: out, total, pct: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, total ? v / total : 0])) };
}

/** Map km per week a given leg mode gets from a weekly real-km volume. */
function rate(weekly, mode, settings) {
  return GROUPS.reduce((sum, g) => (g === 'ride' && !settings.countCycling ? sum : sum + (weekly[g] || 0) * multiplier(g, mode, settings)), 0);
}

/**
 * Expected arrival home at the current pace (last 4 weeks).
 * On a sea leg: one scenario per mode for the current crossing.
 * @returns {{weekly, scenarios: [{mode|null, weeks, eta: ISO|null}]}}
 */
export function forecast(state, activities, now = new Date(), weeks = 4) {
  const s = state.settings;
  const weekly = weeklyFromHistory(activities, s, now, weeks);
  if (state.finished) return { weekly, finished: true, scenarios: [] };
  const remaining = { land: 0, sea: {} };
  for (const leg of state.legs) {
    const end = leg.startKm + leg.km;
    if (end <= state.traveledKm) continue;
    const km = end - Math.max(state.traveledKm, leg.startKm);
    if (leg.kind === 'land') remaining.land += km;
    else remaining.sea[leg.crossing] = (remaining.sea[leg.crossing] ?? 0) + km;
  }
  const planned = (id) => state.modes[id] ?? (s.seaDefault === 'swim' ? 'swim' : 'ferry');
  const scenario = (override) => {
    let w = remaining.land ? remaining.land / rate(weekly, 'land', s) : 0;
    for (const [id, km] of Object.entries(remaining.sea)) {
      const mode = override && id === state.currentCrossing?.id ? override : planned(id);
      w += km / rate(weekly, mode, s);
    }
    const eta = Number.isFinite(w) ? new Date(now.getTime() + w * 7 * DAY).toISOString() : null;
    return { mode: override ?? null, weeks: w, eta };
  };
  const scenarios = state.currentCrossing ? [scenario('ferry'), scenario('swim')] : [scenario(null)];
  return { weekly, finished: false, scenarios };
}

/** Suggested weekly goal: the 8-week average of counted real km, rounded up to 5 km. */
export function weeklyGoal(state, activities, now = new Date()) {
  const w = weeklyFromHistory(activities, state.settings, now, 8);
  const avg = GROUPS.reduce((x, g) => (g === 'ride' && !state.settings.countCycling ? x : x + w[g]), 0);
  return Math.max(5, Math.ceil(avg / 5) * 5);
}
