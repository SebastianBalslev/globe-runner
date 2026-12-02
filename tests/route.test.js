import test from 'node:test';
import assert from 'node:assert/strict';
import { worldTour as route } from './helpers.js';
import { buildLegs, positionAt } from '../js/game/route.js';

const startable = route.stops.filter((s) => s.startable);

test('route data: required fields, unique ids, valid time zones', () => {
  const ids = new Set();
  for (const s of route.stops) {
    for (const k of ['id', 'name', 'type', 'lat', 'lng', 'tz', 'wiki']) assert.ok(s[k] !== undefined && s[k] !== '', `${s.id}.${k}`);
    assert.ok(['city', 'landmark', 'sea'].includes(s.type), s.id);
    assert.ok(!ids.has(s.id), `duplicate ${s.id}`);
    ids.add(s.id);
    assert.ok(Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180, s.id);
    assert.doesNotThrow(() => new Intl.DateTimeFormat('en', { timeZone: s.tz }), `${s.id} tz ${s.tz}`);
    if (s.type === 'sea') {
      assert.ok(s.crossing && s.crossingName && s.waterKind, s.id);
      assert.equal(s.startable, false);
    } else {
      assert.match(s.iso, /^[A-Z]{2}$/, s.id);
      assert.ok(s.country && s.continent, s.id);
    }
    if (s.startable) assert.equal(s.type, 'city', `${s.id}: only cities are startable`);
  }
});

test('route data: every crossing is one contiguous block between two land stops', () => {
  const st = route.stops, n = st.length;
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    const s = st[i];
    if (s.type !== 'sea') continue;
    const prev = st[(i - 1 + n) % n];
    if (prev.type === 'sea') { assert.equal(prev.crossing, s.crossing, `${prev.id}→${s.id}`); continue; }
    assert.ok(!seen.has(s.crossing), `crossing ${s.crossing} appears twice`);
    seen.add(s.crossing);
  }
  assert.ok(seen.size >= 10);
});

test('the World Tour is a closed loop from every startable city, both directions', () => {
  const ref = buildLegs(route, 'copenhagen', 'east');
  for (const city of startable) {
    for (const dir of ['east', 'west']) {
      const { legs, totalKm, landKm, seaKm } = buildLegs(route, city.id, dir);
      assert.equal(legs.length, route.stops.length);
      assert.equal(legs[0].from.id, city.id);
      assert.equal(legs.at(-1).to.id, city.id, `${city.id} ${dir} returns home`);
      for (let i = 1; i < legs.length; i++) assert.equal(legs[i].from.id, legs[i - 1].to.id);
      const visited = new Set(legs.map((l) => l.from.id));
      assert.equal(visited.size, route.stops.length, 'each stop exactly once');
      assert.ok(Math.abs(totalKm - ref.totalKm) < 1e-6);
      assert.ok(Math.abs(landKm - ref.landKm) < 1e-6 && Math.abs(seaKm - ref.seaKm) < 1e-6);
    }
  }
});

test('route length and land/sea split', () => {
  const { totalKm, landKm, seaKm, crossings } = buildLegs(route, 'copenhagen', 'east');
  console.log(`World Tour: ${totalKm.toFixed(0)} km (land ${landKm.toFixed(0)} km, sea ${seaKm.toFixed(0)} km, ${Object.keys(crossings).length} crossings)`);
  assert.ok(totalKm > 60000 && totalKm < 90000);
  assert.ok(Math.abs(landKm + seaKm - totalKm) < 1e-6);
  assert.ok(crossings['pacific-west'] && crossings['south-atlantic'] && crossings['english-channel']);
});

test('westbound is the eastbound loop reversed', () => {
  const e = buildLegs(route, 'tokyo', 'east').legs, w = buildLegs(route, 'tokyo', 'west').legs;
  assert.equal(e[0].to.id, 'pacific-west');
  assert.equal(w[0].to.id, 'mount-fuji');
  assert.deepEqual(w.map((l) => l.from.id).slice(1).reverse(), e.map((l) => l.to.id).slice(0, -1));
});

test('crossings know where they start and end in each direction', () => {
  const e = buildLegs(route, 'copenhagen', 'east').crossings['south-atlantic'];
  const w = buildLegs(route, 'copenhagen', 'west').crossings['south-atlantic'];
  assert.equal(e.from.id, 'rio-de-janeiro'); assert.equal(e.to.id, 'cape-town');
  assert.equal(w.from.id, 'cape-town'); assert.equal(w.to.id, 'rio-de-janeiro');
  assert.ok(Math.abs(e.km - w.km) < 1e-6);
});

test('positionAt walks along the legs', () => {
  const { legs, totalKm } = buildLegs(route, 'copenhagen', 'east');
  assert.equal(positionAt(legs, 0).lat, legs[0].from.lat);
  const mid = positionAt(legs, legs[3].startKm + legs[3].km / 2);
  assert.equal(mid.legIndex, 3);
  assert.equal(positionAt(legs, totalKm + 1).legIndex, legs.length);
});
