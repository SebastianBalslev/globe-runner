// Achievements: pure evaluation of data/achievements.json against a journey.
//   evaluateAchievements(defs, {state, activities, journey}) →
//     [{id, def, unlocked, at, value, target, visible}]
// "at" is the date the achievement was earned (from activity or event dates),
// so a recalculation always gives the same answer.

const DAY = 86400000;
const localDay = (d) => String(d).slice(0, 10);
const localHour = (d) => Number(String(d).slice(11, 13));

/** Monday (YYYY-MM-DD) of the week of a local date string. */
export function weekOf(dateStr) {
  const d = new Date(`${localDay(dateStr)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Eligible activities of the journey, oldest first, with raw fields joined in. */
export function journeyActivities(state, raw = []) {
  const byId = new Map(raw.map((a) => [String(a.id), a]));
  return state.activities
    .filter((r) => r.group && r.reason !== 'before-start')
    .map((r) => {
      const a = byId.get(String(r.id)) ?? {};
      return { ...r, elevation: a.total_elevation_gain ?? 0, movingTime: a.moving_time ?? 0, localDate: r.date };
    })
    .sort((x, y) => String(x.date).localeCompare(String(y.date)));
}

/** Longest run of consecutive active days; returns {best, current, bestEndedAt, dates of reaching n}. */
export function streaks(days, today = null) {
  const list = [...new Set(days)].sort();
  let best = 0;
  let run = 0;
  let prev = null;
  const reached = {}; // n → first date a streak reached n days
  for (const d of list) {
    run = prev && Date.parse(d) - Date.parse(prev) === DAY ? run + 1 : 1;
    if (!reached[run]) reached[run] = d;
    best = Math.max(best, run);
    prev = d;
  }
  let current = 0;
  if (prev && today) {
    const gap = (Date.parse(today) - Date.parse(prev)) / DAY;
    current = gap <= 1 ? run : 0;
  }
  return { best, current, reached };
}

/** Consecutive active weeks; returns {best, reached}. */
export function weekStreaks(dates) {
  const weeks = [...new Set(dates.map(weekOf))].sort();
  let run = 0;
  let prev = null;
  let best = 0;
  const reached = {};
  for (const w of weeks) {
    run = prev && Date.parse(w) - Date.parse(prev) === 7 * DAY ? run + 1 : 1;
    if (!reached[run]) reached[run] = w;
    best = Math.max(best, run);
    prev = w;
  }
  return { best, reached };
}

/** First date a running sum of f(a) reaches target. */
function cumulative(list, f, target) {
  let sum = 0;
  for (const a of list) {
    sum += f(a);
    if (sum >= target - 1e-9) return { value: sum, at: a.date, done: true, total: list.reduce((x, y) => x + f(y), 0) };
  }
  return { value: sum, at: null, done: false, total: sum };
}

export function evaluateAchievements(defs, { state, activities = [], journey = {} }) {
  const s = state.settings;
  const acts = journeyActivities(state, activities);
  const ev = (type) => state.events.filter((e) => e.type === type);
  const crossed = new Map(ev('crossed').map((e) => [e.crossing, e]));
  const finish = ev('finish')[0] ?? null;
  const scaleChanges = journey.scaleHistory ?? [];
  const daysActive = acts.filter((a) => a.countedRealKm > 0 || a.harbourKm > 0).map((a) => localDay(a.date));

  const rule = {
    single: (d) => {
      const hit = acts.find((a) => a.group === d.sport && a.realKm >= d.km - 1e-9);
      const best = Math.max(0, ...acts.filter((a) => a.group === d.sport).map((a) => a.realKm));
      return { done: !!hit, at: hit?.date, value: Math.min(best, d.km), target: d.km };
    },
    total: (d) => {
      const r = cumulative(acts.filter((a) => a.group === d.sport), (a) => a.realKm, d.km);
      return { done: r.done, at: r.at, value: Math.min(r.total, d.km), target: d.km };
    },
    swimCrossing: (d) => {
      const list = d.crossings ?? Object.keys(state.crossings);
      const hits = list.map((id) => crossed.get(id)).filter((e) => e?.how === 'swim').sort((a, b) => String(a.at).localeCompare(String(b.at)));
      return { done: hits.length > 0, at: hits[0]?.at, value: hits.length ? 1 : 0, target: 1 };
    },
    seaSwim: (d) => {
      const r = cumulative(acts, (a) => a.segments.filter((g) => g.mode === 'swim').reduce((x, g) => x + g.realKm, 0), d.km);
      return { done: r.done, at: r.at, value: Math.min(r.total, d.km), target: d.km };
    },
    streak: (d) => {
      const st = streaks(daysActive);
      return { done: st.best >= d.days, at: st.reached[d.days], value: Math.min(st.best, d.days), target: d.days };
    },
    timeOfDay: (d) => {
      const hits = acts.filter((a) => (d.before != null ? localHour(a.date) < d.before : localHour(a.date) >= d.from));
      return { done: hits.length >= d.count, at: hits[d.count - 1]?.date, value: Math.min(hits.length, d.count), target: d.count };
    },
    weeks: (d) => {
      const w = weekStreaks(daysActive);
      const at = w.reached[d.weeks] ? daysActive.find((x) => weekOf(x) === w.reached[d.weeks]) : null;
      return { done: w.best >= d.weeks, at, value: Math.min(w.best, d.weeks), target: d.weeks };
    },
    elevation: (d) => {
      const r = cumulative(acts, (a) => a.elevation, d.m);
      return { done: r.done, at: r.at, value: Math.min(r.total, d.m), target: d.m };
    },
    countries: (d) => {
      const list = [null, ...ev('country').filter((e) => e.at).map((e) => e.at)];
      return { done: state.countries.length >= d.n, at: list[d.n - 1] ?? (d.n === 1 ? s.startDate : null), value: Math.min(state.countries.length, d.n), target: d.n };
    },
    continent: (d) => {
      const start = state.legs[0].from;
      if (start.continent === d.continent) return { done: true, at: s.startDate ?? null, value: 1, target: 1 };
      const stops = new Map(state.legs.map((l) => [l.to.id, l.to]));
      const hit = ev('arrive').find((e) => stops.get(e.stopId)?.continent === d.continent);
      return { done: !!hit, at: hit?.at, value: hit ? 1 : 0, target: 1 };
    },
    ocean: (d) => {
      const hits = d.crossings.map((id) => crossed.get(id));
      const done = hits.every(Boolean);
      return { done, at: done ? hits.map((e) => e.at).sort().pop() : null, value: hits.filter(Boolean).length, target: d.crossings.length };
    },
    event: (d) => {
      const e = ev(d.event)[0];
      return { done: !!e, at: e?.at, value: e ? 1 : 0, target: 1 };
    },
    trueLegend: () => {
      const ok = !!finish && s.scale === 1 && s.ferryFactor === 1 && scaleChanges.length === 0;
      return { done: ok, at: ok ? finish.at : null, value: ok ? 1 : 0, target: 1 };
    },
    pureRunner: () => {
      const landByOther = acts.some((a) => a.group !== 'run' && a.segments.some((g) => g.mode === 'land'));
      const ok = !!finish && !landByOther;
      return { done: ok, at: ok ? finish.at : null, value: ok ? 1 : 0, target: 1 };
    },
    noShortcuts: () => {
      const ok = !!finish && scaleChanges.length === 0;
      return { done: ok, at: ok ? finish.at : null, value: ok ? 1 : 0, target: 1 };
    },
    fish: () => {
      const ids = Object.keys(state.crossings);
      const swum = ids.filter((id) => crossed.get(id)?.how === 'swim');
      const done = swum.length === ids.length;
      return { done, at: done ? swum.map((id) => crossed.get(id).at).sort().pop() : null, value: swum.length, target: ids.length };
    },
    finishWithin: (d) => {
      const ok = !!finish && !!state.startedAt && Date.parse(finish.at) - Date.parse(state.startedAt) <= d.days * DAY;
      return { done: ok, at: ok ? finish.at : null, value: ok ? 1 : 0, target: 1 };
    },
  };

  return defs.map((def) => {
    const r = rule[def.rule]?.(def) ?? { done: false, value: 0, target: 1 };
    const visible = def.requires !== 'countCycling' || !!s.countCycling;
    return { id: def.id, def, unlocked: r.done && visible, at: r.done ? r.at ?? null : null, value: r.value ?? 0, target: r.target ?? 1, visible };
  });
}
