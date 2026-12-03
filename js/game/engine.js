// The game engine: one pure, deterministic function.
//   computeJourney(activities, settings, legChoices, route) → state
// Same inputs always give the same state, so the whole journey can be rebuilt
// from a fresh Strava sync at any time (nothing derived needs to be stored).
import { buildLegs } from './route.js';
import { eligibility, multiplier } from './rules.js';
import { interpolateGreatCircle } from '../core/geo.js';

const EPS = 1e-9;

/**
 * @param {Array} activities  Strava-shaped: {id, sport_type, start_date, start_date_local,
 *                            distance (m), moving_time, total_elevation_gain, deleted?}
 * @param {object} settings   {startStopId, direction, countCycling, includeVirtualRun,
 *                            includeVirtualRide, seaDefault:'ferry'|'swim'|'ask',
 *                            scale, ferryFactor, startDate:'YYYY-MM-DD'}
 * @param {Array} legChoices  [{legId: crossingId, mode: 'ferry'|'swim', changedAt: ISO}]
 * @param {object} route      route definition (data/routes/*.json)
 */
export function computeJourney(activities, settings, legChoices = [], route) {
  const s = normaliseSettings(settings);
  const { legs, crossings, totalKm, landKm, seaKm } = buildLegs(route, s.startStopId, s.direction);

  // ---- state -------------------------------------------------------------
  let legIdx = 0;
  let kmInLeg = 0;
  let finished = false;
  let finishedAt = null;
  let startedAt = null;
  const modes = {}; // crossingId -> 'ferry' | 'swim' (current, as of timeline position)
  const harbour = []; // {activityId, group, sportType, realKm, crossing, parkedAt}
  const unusedHarbour = []; // harbour km that were never used (crossing finished)
  const events = [];
  const visited = [legs[0].from.id];
  const countries = [];
  const crossingKm = {}; // id -> {ferry, swim} map km travelled on it
  const crossingDone = {}; // id -> 'ferry' | 'swim' | 'mixed'
  const byMode = { land: 0, ferry: 0, swim: 0 };
  const bySport = { run: 0, ride: 0, swim: 0 };
  const seaSwimRealKm = { total: 0 };
  const results = new Map();
  const track = []; // [{fromKm, toKm, mode}] travelled spans in map km, merged

  const addCountry = (stop, at) => {
    if (!stop.iso || countries.includes(stop.iso)) return;
    countries.push(stop.iso);
    events.push({ type: 'country', iso: stop.iso, country: stop.country, stopId: stop.id, at });
  };
  addCountry(legs[0].from, null);

  const modeFor = (crossing) => modes[crossing] ?? (s.seaDefault === 'ask' ? null : s.seaDefault);

  // ---- advance the player with real km of a sport group ------------------
  // Returns { leftKm, reason } — reason why the rest could not be used.
  function advance(res, group, realKm, at) {
    while (realKm > EPS) {
      if (finished) return { leftKm: realKm, reason: 'journey-complete' };
      const leg = legs[legIdx];
      let legMode;
      if (leg.kind === 'land') {
        legMode = 'land';
      } else {
        legMode = modeFor(leg.crossing);
        if (!legMode) {
          park(res, group, realKm, leg.crossing, at, 'no-mode');
          return { leftKm: 0, reason: null };
        }
      }
      const mult = multiplier(group, legMode, s);
      if (!mult) {
        if (leg.kind === 'sea') {
          park(res, group, realKm, leg.crossing, at, 'not-in-mode');
          return { leftKm: 0, reason: null };
        }
        return { leftKm: realKm, reason: 'not-on-land' };
      }
      if (startedAt === null) startedAt = at;
      const remainingLeg = leg.km - kmInLeg;
      const gameKm = realKm * mult;
      let used;
      let realUsed;
      if (gameKm >= remainingLeg - EPS) {
        used = remainingLeg;
        realUsed = Math.min(realKm, used / mult);
      } else {
        used = gameKm;
        realUsed = realKm;
      }
      realKm -= realUsed;
      const fromKm = leg.startKm + kmInLeg;
      const lastSpan = track[track.length - 1];
      if (lastSpan && lastSpan.mode === legMode && Math.abs(lastSpan.toKm - fromKm) < 1e-6) lastSpan.toKm = fromKm + used;
      else track.push({ fromKm, toKm: fromKm + used, mode: legMode });
      kmInLeg += used;
      byMode[legMode] += used;
      bySport[group] += realUsed;
      if (legMode === 'swim') seaSwimRealKm.total += realUsed;
      if (leg.kind === 'sea') {
        const c = (crossingKm[leg.crossing] ??= { ferry: 0, swim: 0 });
        c[legMode] += used;
      }
      res.segments.push({ legIndex: leg.index, mode: legMode, realKm: realUsed, gameKm: used });
      res.countedRealKm += realUsed;
      res.gameKm += used;
      if (kmInLeg >= leg.km - EPS) arrive(leg, at);
    }
    return { leftKm: 0, reason: null };
  }

  function arrive(leg, at) {
    kmInLeg = 0;
    legIdx += 1;
    const stop = leg.to;
    if (stop.type !== 'sea') {
      visited.push(stop.id);
      events.push({ type: 'arrive', stopId: stop.id, at });
      addCountry(stop, at);
    }
    // finished a crossing?
    if (leg.kind === 'sea' && (legIdx >= legs.length || legs[legIdx].crossing !== leg.crossing)) {
      const c = crossingKm[leg.crossing] ?? { ferry: 0, swim: 0 };
      const how = c.swim < EPS ? 'ferry' : c.ferry < EPS ? 'swim' : 'mixed';
      crossingDone[leg.crossing] = how;
      events.push({ type: 'crossed', crossing: leg.crossing, how, at });
      // harbour km left for this crossing can no longer be used
      for (let i = harbour.length - 1; i >= 0; i--) {
        if (harbour[i].crossing !== leg.crossing) continue;
        const [h] = harbour.splice(i, 1);
        unusedHarbour.unshift(h);
        const r = results.get(h.activityId);
        r.harbourKm -= h.realKm;
        r.unusedKm += h.realKm;
        r.reason ??= 'harbour-unused';
      }
    }
    if (legIdx >= legs.length) {
      finished = true;
      finishedAt = at;
      events.push({ type: 'finish', at });
      return;
    }
    const next = legs[legIdx];
    if (next.kind === 'sea' && leg.crossing !== next.crossing) {
      events.push({ type: 'coast', crossing: next.crossing, stopId: next.from.id, at });
    }
  }

  function park(res, group, realKm, crossing, at, why) {
    harbour.push({ activityId: res.id, group, sportType: res.sportType, realKm, crossing, parkedAt: at, why });
    res.harbourKm += realKm;
  }

  // ---- build the timeline -------------------------------------------------
  const acts = dedupe(activities);
  const timeline = [];
  for (const a of acts) {
    const res = {
      id: a.id,
      sportType: a.sport_type,
      group: null,
      date: a.start_date_local ?? a.start_date,
      realKm: (a.distance ?? 0) / 1000,
      countedRealKm: 0,
      gameKm: 0,
      harbourKm: 0,
      unusedKm: 0,
      segments: [],
      reason: null,
    };
    results.set(a.id, res);
    const localDate = String(res.date ?? '').slice(0, 10);
    if (s.startDate && localDate < s.startDate) {
      res.reason = 'before-start';
      continue;
    }
    const el = eligibility(a.sport_type, s);
    res.group = el.group;
    if (el.reason) {
      res.reason = el.reason;
      continue;
    }
    timeline.push({ kind: 'activity', t: timeOf(a), order: 1, key: String(a.id), a, res });
  }
  for (const c of legChoices ?? []) {
    timeline.push({ kind: 'choice', t: Date.parse(c.changedAt), order: 0, key: '', c });
  }
  timeline.sort((x, y) => x.t - y.t || x.order - y.order || cmp(x.key, y.key));

  // ---- run it -------------------------------------------------------------
  for (const item of timeline) {
    if (item.kind === 'choice') {
      const { legId, mode, changedAt } = item.c;
      if (mode !== 'ferry' && mode !== 'swim') continue;
      const prev = modeFor(legId);
      modes[legId] = mode;
      if (prev !== mode) events.push({ type: 'mode', crossing: legId, mode, from: prev, at: changedAt });
      // use harbour km waiting at this crossing that count in the new mode
      if (!finished && legs[legIdx].crossing === legId) {
        const waiting = harbour.filter((h) => h.crossing === legId && multiplier(h.group, mode, s) > 0);
        for (const h of waiting) {
          harbour.splice(harbour.indexOf(h), 1);
          const res = results.get(h.activityId);
          res.harbourKm -= h.realKm;
          const before = res.segments.length;
          const out = advance(res, h.group, h.realKm, changedAt);
          for (let i = before; i < res.segments.length; i++) res.segments[i].fromHarbour = true;
          if (out.leftKm > EPS) {
            res.unusedKm += out.leftKm;
            res.reason ??= out.reason;
          }
        }
      }
      continue;
    }
    const { res, a } = item;
    const at = a.start_date ?? a.start_date_local;
    if (finished) {
      res.reason = 'journey-complete';
      continue;
    }
    const out = advance(res, res.group, res.realKm, at);
    if (out.leftKm > EPS) {
      res.unusedKm += out.leftKm;
      res.reason = out.reason;
    }
  }

  // ---- derive status ------------------------------------------------------
  for (const r of results.values()) r.status = statusOf(r);
  const traveledKm = finished ? totalKm : legs[legIdx].startKm + kmInLeg;
  const leg = finished ? null : legs[legIdx];
  const position = finished
    ? { lat: legs[0].from.lat, lng: legs[0].from.lng }
    : interpolateGreatCircle(leg.from, leg.to, kmInLeg / leg.km);
  let status = 'land';
  let currentCrossing = null;
  if (finished) status = 'finished';
  else if (leg.kind === 'sea') {
    const c = crossings[leg.crossing];
    const mode = modeFor(leg.crossing);
    const done = legs.filter((l) => l.crossing === c.id && l.index < legIdx).reduce((x, l) => x + l.km, 0) + kmInLeg;
    currentCrossing = { ...c, mode, doneKm: done, remainingKm: c.km - done };
    status = mode ? 'sea' : 'awaiting-choice';
  }
  const done = Object.values(crossingDone);
  return {
    settings: s,
    legs,
    crossings,
    totalKm,
    landKm,
    seaKm,
    traveledKm,
    remainingKm: totalKm - traveledKm,
    progress: totalKm ? traveledKm / totalKm : 0,
    status,
    finished,
    startedAt,
    finishedAt,
    position: { ...position, legIndex: finished ? legs.length : legIdx, kmInLeg },
    nextStop: leg ? leg.to : null,
    nextStopKm: leg ? leg.km - kmInLeg : 0,
    nextCity: leg ? nextNonSea(legs, legIdx, traveledKm) : null,
    currentCrossing,
    modes: { ...modes },
    harbour: harbour.map((h) => ({ ...h })),
    unusedHarbour,
    visited,
    countries,
    events,
    track,
    byMode,
    bySport,
    sea: {
      crossed: done.length,
      ferried: done.filter((x) => x === 'ferry').length,
      swum: done.filter((x) => x === 'swim').length,
      mixed: done.filter((x) => x === 'mixed').length,
      swimRealKm: seaSwimRealKm.total,
      byCrossing: { ...crossingDone },
    },
    activities: [...results.values()].sort((x, y) => cmp(String(y.date), String(x.date))),
  };
}

// ---- helpers --------------------------------------------------------------
export function normaliseSettings(settings) {
  const s = {
    direction: 'east',
    countCycling: false,
    includeVirtualRun: true,
    includeVirtualRide: true,
    seaDefault: 'ferry',
    scale: 1,
    ferryFactor: 1,
    startDate: null,
    ...settings,
  };
  if (!s.startStopId) throw new Error('settings.startStopId is required');
  if (!(s.scale > 0)) throw new Error('settings.scale must be > 0');
  if (!(s.ferryFactor > 0)) throw new Error('settings.ferryFactor must be > 0');
  return s;
}

/** Last version of each activity id wins; deleted activities are dropped. */
export function dedupe(activities) {
  const byId = new Map();
  for (const a of activities ?? []) byId.set(a.id, a);
  return [...byId.values()].filter((a) => !a.deleted);
}

function timeOf(a) {
  const t = Date.parse(a.start_date ?? a.start_date_local);
  return Number.isFinite(t) ? t : 0;
}

function statusOf(r) {
  if (r.reason && r.countedRealKm < EPS && r.harbourKm < EPS) return 'not-counted';
  if (r.harbourKm > EPS) return 'harbour';
  if (r.unusedKm > EPS) return 'partial';
  return r.countedRealKm > EPS ? 'counted' : 'not-counted';
}

function nextNonSea(legs, i, traveledKm) {
  for (let k = i; k < legs.length; k++) {
    if (legs[k].to.type !== 'sea') return { stop: legs[k].to, km: legs[k].startKm + legs[k].km - traveledKm };
  }
  return null;
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
