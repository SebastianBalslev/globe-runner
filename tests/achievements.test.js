import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeJourney } from '../js/game/engine.js';
import { evaluateAchievements, streaks, weekStreaks, weekOf } from '../js/game/achievements.js';
import { weeklySeries, records, distribution, forecast, weeklyGoal } from '../js/game/stats.js';
import { worldTour, mini, act, base } from './helpers.js';

const defs = JSON.parse(fs.readFileSync(new URL('../data/achievements.json', import.meta.url))).achievements;
const evalAll = (acts, settings, journey = {}, choices = [], route = mini) => {
  const state = computeJourney(acts, settings, choices, route);
  return Object.fromEntries(evaluateAchievements(defs, { state, activities: acts, journey }).map((a) => [a.id, a]));
};

test('there are at least 40 achievements with unique ids and i18n text', () => {
  const en = JSON.parse(fs.readFileSync(new URL('../i18n/en.json', import.meta.url)));
  assert.ok(defs.length >= 40);
  assert.equal(new Set(defs.map((d) => d.id)).size, defs.length);
  for (const d of defs) {
    assert.ok(en.achievement[d.id]?.name, `name for ${d.id}`);
    assert.ok(en.achievement[d.id]?.desc, `desc for ${d.id}`);
  }
});

test('single-run distances unlock on the right day', () => {
  const a = evalAll([act('Run', 4, 0), act('Run', 10.5, 1), act('Run', 22, 2)], { ...base, scale: 1 });
  assert.ok(a['run-5k'].unlocked && a['run-10k'].unlocked && a['run-half'].unlocked);
  assert.equal(a['run-marathon'].unlocked, false);
  assert.equal(a['run-marathon'].value, 22);
  assert.equal(a['run-5k'].at.slice(0, 10), '2027-01-02');
  assert.equal(a['run-half'].at.slice(0, 10), '2027-01-03');
});

test('cycling achievements are hidden when cycling is off', () => {
  const off = evalAll([act('Ride', 120, 0)], base);
  assert.equal(off['ride-100'].visible, false);
  assert.equal(off['ride-100'].unlocked, false);
  const on = evalAll([act('Ride', 120, 0)], { ...base, countCycling: true });
  assert.ok(on['ride-50'].unlocked && on['ride-100'].unlocked);
  assert.equal(on['ride-200'].unlocked, false);
});

test('streaks and weekly warrior', () => {
  assert.deepEqual(streaks(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-05']).best, 3);
  assert.equal(streaks(['2027-01-01', '2027-01-02'], '2027-01-03').current, 2);
  assert.equal(streaks(['2027-01-01', '2027-01-02'], '2027-01-05').current, 0);
  assert.equal(weekOf('2027-01-07T10:00:00Z'), '2027-01-04');
  const dates = Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(2027, 0, 4 + i * 7)).toISOString());
  assert.equal(weekStreaks(dates).best, 13);
  const acts = Array.from({ length: 7 }, (_, i) => act('Run', 3, i));
  const a = evalAll(acts, { ...base, scale: 1 });
  assert.ok(a['streak-3'].unlocked && a['streak-7'].unlocked && !a['streak-30'].unlocked);
});

test('early bird and night owl use local start time', () => {
  const early = Array.from({ length: 10 }, (_, i) => act('Run', 1, i)); // 08:00 by default
  assert.equal(evalAll(early, base)['early-bird'].unlocked, false);
  const t = (day, h) => new Date(Date.UTC(2027, 0, 1 + day, h)).toISOString();
  const birds = Array.from({ length: 10 }, (_, i) => act('Run', 1, i, { start_date: t(i, 6), start_date_local: t(i, 6) }));
  assert.ok(evalAll(birds, base)['early-bird'].unlocked);
  const owls = Array.from({ length: 10 }, (_, i) => act('Run', 1, i, { start_date: t(i, 21), start_date_local: t(i, 21) }));
  assert.ok(evalAll(owls, base)['night-owl'].unlocked);
});

test('elevation accumulates to Mont Blanc', () => {
  const acts = Array.from({ length: 5 }, (_, i) => act('Run', 10, i, { total_elevation_gain: 1000 }));
  const a = evalAll(acts, base);
  assert.ok(a['elev-mont-blanc'].unlocked);
  assert.equal(a['elev-mont-blanc'].at.slice(0, 10), '2027-01-05');
  assert.equal(a['elev-kilimanjaro'].value, 5000);
});

test('sea swimming: first crossing swum and sea km', () => {
  const acts = [act('Run', 112, 0), act('Swim', 250, 1)];
  const a = evalAll(acts, { ...base, seaDefault: 'swim' });
  assert.ok(a['swim-first-sea'].unlocked);
  assert.ok(a['swim-sea-10'].unlocked && a['swim-sea-100'].unlocked);
  assert.equal(a['swim-channel'].unlocked, false);
});

test('around the world, True Legend, No Shortcuts, Pure Runner, Fish and Phileas Fogg', () => {
  const acts = [act('Run', 112, 0), act('Swim', 223, 1), act('Run', 340, 2)];
  const s = { ...base, seaDefault: 'swim', scale: 1, ferryFactor: 1 };
  const a = evalAll(acts, s);
  for (const id of ['around-the-world', 'true-legend', 'no-shortcuts', 'pure-runner', 'fish', 'phileas-fogg']) assert.ok(a[id].unlocked, id);
  const b = evalAll(acts, s, { scaleHistory: [{ fromId: 'explorer', toId: 'legend', at: '2027-01-01T00:00:00Z' }] });
  assert.equal(b['true-legend'].unlocked, false);
  assert.equal(b['no-shortcuts'].unlocked, false);
  const slow = [act('Run', 112, 0), act('Swim', 223, 1), act('Run', 340, 100)];
  assert.equal(evalAll(slow, s)['phileas-fogg'].unlocked, false);
  const rode = [act('Ride', 112, 0), act('Swim', 223, 1), act('Run', 340, 2)];
  assert.equal(evalAll(rode, { ...s, countCycling: true })['pure-runner'].unlocked, false);
});

test('world tour: countries, continents, date line, equator, halfway', () => {
  const acts = Array.from({ length: 400 }, (_, i) => act(i % 5 ? 'Run' : 'Swim', i % 5 ? 15 : 3, i, { id: `w${i}` }));
  const a = evalAll(acts, { startStopId: 'copenhagen', direction: 'east', scale: 100, seaDefault: 'ferry', ferryFactor: 3 }, {}, [], worldTour);
  for (const id of ['country-first', 'country-10', 'country-25', 'country-50', 'continent-europe', 'continent-asia', 'continent-oceania', 'ocean-pacific', 'ocean-indian', 'ocean-atlantic', 'dateline', 'equator', 'halfway', 'around-the-world']) assert.ok(a[id].unlocked, id);
  assert.equal(a['continent-europe'].at, null); // home continent: from the start
  assert.equal(a.fish.unlocked, false);
});

test('statistics: weekly series, records, distribution', () => {
  const acts = [act('Run', 10, 0, { moving_time: 3000 }), act('Run', 20, 1, { moving_time: 6000 }), act('Swim', 2, 1)];
  const state = computeJourney(acts, { ...base, scale: 1 }, [], mini);
  const w = weeklySeries(state, { count: 2, now: new Date('2027-01-05T12:00:00Z') });
  assert.equal(w.length, 2);
  assert.equal(w[0].run, 30); // week of 28 Dec 2026 holds 1–2 Jan 2027
  const r = records(state, acts, new Date('2027-01-03T12:00:00Z'));
  assert.equal(r.longest.run.realKm, 20);
  assert.equal(r.bestWeek.km, 32);
  assert.equal(Math.round(r.pace.run.secPerKm), 300);
  assert.equal(r.streak.best, 2);
  const d = distribution(state);
  assert.equal(d.pct.run, 1);
});

test('forecast: one scenario on land, two at sea; finished has none', () => {
  const now = new Date('2027-01-29T12:00:00Z');
  const acts = Array.from({ length: 28 }, (_, i) => act('Run', 1, i));
  const land = forecast(computeJourney(acts.slice(0, 2), base, [], mini), acts, now);
  assert.equal(land.scenarios.length, 1);
  assert.ok(land.scenarios[0].weeks > 0 && land.scenarios[0].eta);
  const atSea = computeJourney([act('Run', 112, 0)], { ...base, seaDefault: 'ask' }, [], mini);
  const f = forecast(atSea, [...acts, act('Swim', 3, 20)], now);
  assert.deepEqual(f.scenarios.map((x) => x.mode), ['ferry', 'swim']);
  assert.ok(f.scenarios[1].weeks > f.scenarios[0].weeks);
  assert.equal(weeklyGoal(atSea, acts, now) >= 5, true);
});
