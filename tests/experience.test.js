import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeJourney, routeMarkers } from '../js/game/engine.js';
import { buildLegs } from '../js/game/route.js';
import { buildJournal, passportSummary } from '../js/game/journal.js';
import { selectMoments, eventKey, syncSummary } from '../js/game/moments.js';
import { countryStamp, seaStamp, hash } from '../js/ui/stamps.js';
import { changeScale } from '../js/game/scales.js';
import { standardOffsetMinutes } from '../js/core/time.js';
import { worldTour, mini, act, base } from './helpers.js';

const run = (days, km = 30) => Array.from({ length: days }, (_, i) => act('Run', km, i, { id: `r${i}` }));

test('route markers: one date line, two equator crossings, a halfway point per crossing', () => {
  for (const direction of ['east', 'west']) {
    const { legs, crossings } = buildLegs(worldTour, 'copenhagen', direction);
    const m = routeMarkers(legs, crossings);
    assert.equal(m.filter((x) => x.type === 'dateline').length, 1);
    assert.equal(m.filter((x) => x.type === 'equator').length, 2);
    assert.equal(m.filter((x) => x.type === 'sea-halfway').length, Object.keys(crossings).length);
    for (let i = 1; i < m.length; i++) assert.ok(m[i].km >= m[i - 1].km);
  }
});

test('a full world tour emits borders, time zones, date line and equator events in route order', () => {
  const acts = Array.from({ length: 400 }, (_, i) => act(i % 5 ? 'Run' : 'Swim', i % 5 ? 15 : 3, i, { id: `w${i}` }));
  const st = computeJourney(acts, { startStopId: 'copenhagen', direction: 'east', scale: 100, seaDefault: 'ferry', ferryFactor: 3 }, [], worldTour);
  assert.ok(st.finished);
  const types = st.events.map((e) => e.type);
  assert.ok(types.includes('dateline'));
  assert.equal(types.filter((x) => x === 'equator').length, 2);
  assert.ok(types.filter((x) => x === 'timezone').length > 10);
  const tr = st.events.find((e) => e.type === 'border' && e.iso === 'TR');
  assert.equal(tr.country, 'Türkiye');
  assert.equal(tr.first, true);
  for (let i = 1; i < st.events.length; i++) assert.ok(st.events[i].km >= st.events[i - 1].km - 1e-6, 'events in route order');
  // re-entering a country is a border but not a new country
  assert.ok(st.events.some((e) => e.type === 'border' && !e.first));
});

test('border events on the mini route', () => {
  const st = computeJourney([act('Run', 700, 0)], base, [], mini);
  const borders = st.events.filter((e) => e.type === 'border').map((e) => e.iso);
  assert.deepEqual(borders, ['BB', 'CC', 'AA']);
});

test('journal: newest first, includes arrivals, crossings, activities, scale changes and sights', () => {
  const st = computeJourney(run(3, 120), base, [], mini);
  const j = buildJournal(st, { scaleHistory: [{ fromId: 'explorer', toId: 'marathoner', at: '2027-02-01T10:00:00Z' }], sights: [{ title: 'Some Tower', seenAt: '2027-02-02T10:00:00Z' }] });
  assert.equal(j[0].kind, 'spotted');
  assert.equal(j[1].kind, 'scale');
  const kinds = new Set(j.map((e) => e.kind));
  for (const k of ['start', 'arrive', 'border', 'crossed', 'activity']) assert.ok(kinds.has(k), k);
  for (let i = 1; i < j.length; i++) assert.ok(Date.parse(j[i - 1].at ?? 0) >= Date.parse(j[i].at ?? 0) || !j[i].at);
});

test('passport summary counts countries and continents', () => {
  const st = computeJourney(run(2, 100), base, [], mini);
  const p = passportSummary(st);
  assert.deepEqual(p.countries.map((c) => c.iso), st.countries);
  assert.equal(p.totalCountries, 3);
});

test('moments: few arrivals → one moment each; many → summary + last postcard; seen are skipped', () => {
  const small = computeJourney([act('Run', 120, 0)], base, [], mini);
  const m1 = selectMoments(small.events, new Set());
  assert.deepEqual(m1.map((m) => m.kind), ['postcard', 'welcome']);
  assert.deepEqual(selectMoments(small.events, new Set(small.events.map(eventKey))), []);

  const big = computeJourney(run(60, 40), { startStopId: 'copenhagen', direction: 'east', scale: 10, seaDefault: 'ferry', ferryFactor: 3 }, [], worldTour);
  const m2 = selectMoments(big.events, new Set());
  assert.equal(m2[0].kind, 'summary');
  assert.ok(m2[0].cities > 3);
  assert.equal(m2[m2.length - 1].kind, 'postcard');
  assert.ok(m2.length <= 6);
});

test('sync summary: km per sport and distance closer to the next city', () => {
  const a1 = act('Run', 20, 0, { id: 'x1' });
  const a2 = act('Run', 10, 1, { id: 'x2' });
  const before = computeJourney([a1], base, [], mini);
  const after = computeJourney([a1, a2], base, [], mini);
  const s = syncSummary(before, after, ['x2']);
  assert.deepEqual(s.parts, [{ group: 'run', km: 10 }]);
  assert.ok(Math.abs(s.gainedKm - 10) < 1e-6);
  assert.equal(s.target.id, 'b');
  assert.equal(s.arrived, false);
});

test('stamps are deterministic SVG and escape names', () => {
  const a = countryStamp({ iso: 'TR', country: 'Türkiye', date: '2027-03-01T10:00:00Z' });
  assert.equal(a, countryStamp({ iso: 'TR', country: 'Türkiye', date: '2027-03-01T10:00:00Z' }));
  assert.match(a, /^<svg/);
  assert.match(a, /01 MAR 2027/);
  assert.doesNotMatch(countryStamp({ iso: 'XX', country: '<script>' }), /<script>/);
  assert.match(seaStamp({ id: 'english-channel', name: 'English Channel', how: 'swim' }), /CROSSED BY SWIMMING/);
  assert.notEqual(hash('DK'), hash('DE'));
});

test('changeScale records history, recalculates and keeps a custom ferry factor', () => {
  const j = { settings: { scaleId: 'explorer', scale: 10, ferryFactor: 3 }, scaleHistory: [] };
  const j2 = changeScale(j, 'legend', new Date('2027-03-03T00:00:00Z'));
  assert.deepEqual(j2.settings, { scaleId: 'legend', scale: 1, ferryFactor: 1 });
  assert.deepEqual(j2.scaleHistory, [{ fromId: 'explorer', toId: 'legend', at: '2027-03-03T00:00:00.000Z' }]);
  const custom = changeScale({ ...j, settings: { ...j.settings, ferryFactor: 2 } }, 'marathoner');
  assert.equal(custom.settings.ferryFactor, 2);
  assert.equal(changeScale(j, 'explorer'), j);
  // same activities, smaller multiplier → less distance
  const acts = run(3, 20);
  const a = computeJourney(acts, { ...base, scale: 10 }, [], mini);
  const b = computeJourney(acts, { ...base, scale: 1 }, [], mini);
  assert.ok(a.traveledKm > b.traveledKm);
});

test('standard time zone offsets ignore daylight saving', () => {
  assert.equal(standardOffsetMinutes('Europe/Copenhagen'), 60);
  assert.equal(standardOffsetMinutes('America/New_York'), -300);
  assert.equal(standardOffsetMinutes('Asia/Kolkata'), 330);
  assert.equal(standardOffsetMinutes('Not/AZone'), null);
});
