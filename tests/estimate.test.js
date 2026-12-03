import test from 'node:test';
import assert from 'node:assert/strict';
import { weeklyFromHistory, estimateWeeks, durationParts, crossingEstimate } from '../js/game/estimate.js';
import { buildLegs } from '../js/game/route.js';
import { worldTour } from './helpers.js';

const route = buildLegs(worldTour, 'copenhagen', 'east');
const now = new Date('2027-03-01T12:00:00Z');
const daysAgo = (d, sport, km) => ({ id: d + sport, sport_type: sport, start_date: new Date(now - d * 86400000).toISOString(), distance: km * 1000 });

test('weekly average over the last 8 weeks, per sport, respecting virtual toggles', () => {
  const acts = [daysAgo(1, 'Run', 80), daysAgo(10, 'Ride', 160), daysAgo(20, 'Swim', 8), daysAgo(3, 'VirtualRun', 16), daysAgo(70, 'Run', 500), daysAgo(2, 'Walk', 50)];
  const w = weeklyFromHistory(acts, { includeVirtualRun: true }, now);
  assert.equal(w.run, 12); assert.equal(w.ride, 20); assert.equal(w.swim, 1); assert.equal(w.count, 4);
  assert.equal(weeklyFromHistory(acts, { includeVirtualRun: false }, now).run, 10);
});

test('Legend at 32 km/week of running is a lifelong challenge', () => {
  const e = estimateWeeks(route, { run: 32, ride: 0, swim: 0 }, { scale: 1, ferryFactor: 1, seaDefault: 'ferry' });
  assert.ok(Math.abs(e.weeks - route.totalKm / 32) < 1e-6);
  const d = durationParts(e.weeks);
  assert.equal(d.key, 'duration.years');
  assert.ok(d.n > 40 && d.n < 50);
});

test('ferry factor, cycling and scale change the estimate', () => {
  const w = { run: 30, ride: 60, swim: 2 };
  const base = { scale: 10, ferryFactor: 3, seaDefault: 'ferry', countCycling: false };
  const a = estimateWeeks(route, w, base);
  assert.ok(Math.abs(a.landWeeks - route.landKm / 300) < 1e-6);
  assert.ok(Math.abs(a.seaWeeks - route.seaKm / 900) < 1e-6);
  const b = estimateWeeks(route, w, { ...base, countCycling: true });
  assert.ok(b.weeks < a.weeks);
  const c = estimateWeeks(route, w, { ...base, scale: 50 });
  assert.ok(Math.abs(c.weeks * 5 - a.weeks) < 1e-6);
});

test('swim crossings depend on swimming only; no swimming means never', () => {
  const e = estimateWeeks(route, { run: 30, ride: 0, swim: 0 }, { scale: 10, ferryFactor: 3, seaDefault: 'swim' });
  assert.equal(e.seaMode, 'swim');
  assert.equal(durationParts(e.weeks).key, 'duration.never');
  const ask = estimateWeeks(route, { run: 30, ride: 0, swim: 0 }, { scale: 10, ferryFactor: 3, seaDefault: 'ask' });
  assert.equal(ask.seaMode, 'ferry');
});

test('duration wording', () => {
  assert.deepEqual(durationParts(0.5), { key: 'duration.days', n: 4 });
  assert.deepEqual(durationParts(6), { key: 'duration.weeks', n: 6 });
  assert.deepEqual(durationParts(43), { key: 'duration.months', n: 10 });
  assert.equal(durationParts(2140).key, 'duration.years');
});

test('crossing estimate: ferry uses running (+cycling) × scale × ferry factor, swim uses swims × scale', () => {
  const e = crossingEstimate(6000, { run: 30, ride: 50, swim: 2 }, { scale: 10, ferryFactor: 3, countCycling: false });
  assert.ok(Math.abs(e.ferryWeeks - 6000 / 900) < 1e-9);
  assert.ok(Math.abs(e.swimWeeks - 6000 / 20) < 1e-9);
  const c = crossingEstimate(6000, { run: 30, ride: 50, swim: 0 }, { scale: 10, ferryFactor: 3, countCycling: true });
  assert.ok(Math.abs(c.ferryWeeks - 6000 / 2400) < 1e-9);
  assert.equal(c.swimWeeks, Infinity);
});
