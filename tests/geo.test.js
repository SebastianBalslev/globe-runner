import test from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm, interpolateGreatCircle, greatCirclePoints, splitAtAntimeridian, unwrapLongitudes, normLng } from '../js/core/geo.js';

const cph = { lat: 55.6761, lng: 12.5683 }, ber = { lat: 52.52, lng: 13.405 };
const tokyo = { lat: 35.6762, lng: 139.6503 }, hnl = { lat: 21.3069, lng: -157.8583 };

test('haversine: known distances (R = 6371 km)', () => {
  assert.ok(Math.abs(haversineKm(cph, ber) - 355) < 2);
  assert.ok(Math.abs(haversineKm({ lat: 51.5074, lng: -0.1278 }, { lat: 48.8566, lng: 2.3522 }) - 343.5) < 1);
  assert.ok(Math.abs(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 }) - Math.PI * 6371) < 1e-6);
  assert.equal(haversineKm(cph, cph), 0);
  assert.ok(Math.abs(haversineKm(tokyo, hnl) - haversineKm(hnl, tokyo)) < 1e-9);
});

test('interpolation: endpoints, midpoint and additivity along the great circle', () => {
  assert.deepEqual(interpolateGreatCircle(cph, ber, 0), cph);
  assert.deepEqual(interpolateGreatCircle(cph, ber, 1), ber);
  const d = haversineKm(tokyo, hnl);
  for (const f of [0.1, 0.37, 0.5, 0.9]) {
    const p = interpolateGreatCircle(tokyo, hnl, f);
    assert.ok(Math.abs(haversineKm(tokyo, p) - f * d) < 1e-6);
    assert.ok(Math.abs(haversineKm(p, hnl) - (1 - f) * d) < 1e-6);
  }
});

test('antimeridian: Tokyo → Honolulu is split into two drawable parts', () => {
  const pts = greatCirclePoints(tokyo, hnl, 50);
  const parts = splitAtAntimeridian(pts);
  assert.equal(parts.length, 2);
  for (const part of parts) {
    for (let i = 1; i < part.length; i++) assert.ok(Math.abs(part[i].lng - part[i - 1].lng) < 180);
  }
  const endA = parts[0].at(-1), startB = parts[1][0];
  assert.equal(endA.lng, 180);
  assert.equal(startB.lng, -180);
  assert.equal(endA.lat, startB.lat);
  // all points are in [-180, 180]
  for (const p of parts.flat()) assert.ok(p.lng >= -180 && p.lng <= 180);
});

test('antimeridian: a route that does not cross stays in one part', () => {
  assert.equal(splitAtAntimeridian(greatCirclePoints(cph, ber)).length, 1);
});

test('unwrap: longitudes become continuous', () => {
  const u = unwrapLongitudes([{ lat: 0, lng: 170 }, { lat: 0, lng: -175 }, { lat: 0, lng: -160 }]);
  assert.deepEqual(u.map((p) => p.lng), [170, 185, 200]);
  assert.equal(normLng(185), -175);
  assert.equal(normLng(-180), -180);
});
