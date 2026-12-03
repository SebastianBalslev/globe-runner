// The journal: one timeline of everything that happened on the journey.
// Pure: built from the engine state plus a few stored extras (scale changes,
// sights seen). Each entry is {at, km, kind, icon, key, vars} – text comes from i18n.

const SPORT_ICON = { run: '🏃', ride: '🚴', swim: '🏊' };

export function buildJournal(state, { scaleHistory = [], sights = [], startedAt = null } = {}) {
  const stops = new Map(state.legs.map((l) => [l.to.id, l.to]));
  stops.set(state.legs[0].from.id, state.legs[0].from);
  const crossing = (id) => state.crossings[id];
  const out = [];
  const start = state.legs[0].from;
  out.push({ at: startedAt ?? state.settings.startDate ?? null, km: 0, kind: 'start', icon: '🧭', key: 'journal.start', vars: { city: start.name, iso: start.iso } });

  for (const e of state.events) {
    const base = { at: e.at, km: e.km ?? 0 };
    switch (e.type) {
      case 'arrive': {
        const s = stops.get(e.stopId);
        out.push({ ...base, kind: 'arrive', icon: s.type === 'landmark' ? '★' : '📍', key: s.type === 'landmark' ? 'journal.sight' : 'journal.arrive', vars: { city: s.name, iso: s.iso }, stopId: s.id });
        break;
      }
      case 'border':
        out.push({ ...base, kind: 'border', icon: '🛂', key: e.first ? 'journal.newCountry' : 'journal.border', vars: { country: e.country, iso: e.iso } });
        break;
      case 'coast':
        out.push({ ...base, kind: 'coast', icon: '🌊', key: 'journal.coast', vars: { sea: crossing(e.crossing).name } });
        break;
      case 'sea-halfway':
        out.push({ ...base, kind: 'milestone', icon: '🧭', key: 'journal.halfway', vars: { sea: crossing(e.crossing).name } });
        break;
      case 'crossed':
        out.push({ ...base, kind: 'crossed', icon: e.how === 'swim' ? '🏊' : e.how === 'mixed' ? '⛴️🏊' : '⛴️', key: `journal.crossed.${e.how}`, vars: { sea: crossing(e.crossing).name } });
        break;
      case 'mode':
        out.push({ ...base, kind: 'choice', icon: e.mode === 'swim' ? '🏊' : '⛴️', key: e.from ? 'journal.switched' : 'journal.chose', vars: { mode: e.mode, sea: crossing(e.crossing).name } });
        break;
      case 'dateline':
        out.push({ ...base, kind: 'milestone', icon: '📅', key: 'journal.dateline', vars: {} });
        break;
      case 'equator':
        out.push({ ...base, kind: 'milestone', icon: '🌐', key: `journal.equator.${e.toward}`, vars: {} });
        break;
      case 'timezone':
        out.push({ ...base, kind: 'timezone', icon: '🕐', key: 'journal.timezone', vars: { delta: (e.deltaHours > 0 ? '+' : '') + e.deltaHours } });
        break;
      case 'journey-halfway':
        out.push({ ...base, kind: 'milestone', icon: '🌍', key: 'journal.halfwayWorld', vars: {} });
        break;
      case 'finish':
        out.push({ ...base, kind: 'finish', icon: '🏁', key: 'journal.finish', vars: { city: start.name } });
        break;
      default:
        break; // 'country' is covered by 'border'
    }
  }

  for (const a of state.activities) {
    if (!(a.countedRealKm > 0 || a.harbourKm > 0)) continue;
    out.push({ at: a.date, km: null, kind: 'activity', icon: SPORT_ICON[a.group] ?? '•', key: `journal.activity.${a.group}`, vars: { real: a.realKm, game: a.gameKm, harbour: a.harbourKm }, activityId: a.id });
  }
  for (const s of scaleHistory) {
    out.push({ at: s.at, km: null, kind: 'scale', icon: '⚖️', key: 'journal.scale', vars: { from: s.fromId, to: s.toId } });
  }
  for (const s of sights) {
    out.push({ at: s.seenAt, km: null, kind: 'spotted', icon: '🔭', key: 'journal.spotted', vars: { title: s.title }, title: s.title });
  }

  // newest first; same instant: what happened above the activity that caused it
  const rank = (x) => (x.kind === 'activity' ? 1 : 0);
  return out.sort((a, b) => {
    const ta = a.at ? Date.parse(a.at) : 0;
    const tb = b.at ? Date.parse(b.at) : 0;
    if (ta !== tb) return tb - ta;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return (b.km ?? 0) - (a.km ?? 0);
  });
}

/** Country and continent overview for the passport. */
export function passportSummary(state) {
  const stops = [state.legs[0].from, ...state.legs.map((l) => l.to)].filter((s) => s.type !== 'sea');
  const allContinents = [...new Set(stops.map((s) => s.continent).filter(Boolean))];
  const allCountries = [...new Set(stops.map((s) => s.iso).filter(Boolean))];
  const firstAt = new Map();
  firstAt.set(state.legs[0].from.iso, null);
  for (const e of state.events) if (e.type === 'country' && !firstAt.has(e.iso)) firstAt.set(e.iso, e.at);
  const name = new Map(stops.map((s) => [s.iso, s.country]));
  const visitedIds = new Set(state.visited);
  const byContinent = new Map(allContinents.map((c) => [c, new Set()]));
  for (const s of stops) if (visitedIds.has(s.id) && s.continent && s.iso) byContinent.get(s.continent).add(s.iso);
  const continentOf = new Map();
  for (const s of stops) if (visitedIds.has(s.id) && !continentOf.has(s.iso)) continentOf.set(s.iso, s.continent);
  const countries = state.countries.map((iso) => ({ iso, country: name.get(iso) ?? iso, continent: continentOf.get(iso), at: firstAt.get(iso) ?? null }));
  return {
    countries,
    totalCountries: allCountries.length,
    continents: allContinents.map((c) => ({ name: c, visited: byContinent.get(c).size > 0, count: byContinent.get(c).size })),
    timezones: state.events.filter((e) => e.type === 'timezone').length,
    dateline: state.events.some((e) => e.type === 'dateline'),
    equator: state.events.filter((e) => e.type === 'equator').length,
  };
}
