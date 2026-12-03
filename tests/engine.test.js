import test from 'node:test';
import assert from 'node:assert/strict';
import { computeJourney } from '../js/game/engine.js';
import { buildLegs } from '../js/game/route.js';
import { SCALES } from '../js/game/scales.js';
import { mini, worldTour, act, at, base, near, DEG } from './helpers.js';

const J = (acts, settings = {}, choices = [], route = mini) => computeJourney(acts, { ...base, ...settings }, choices, route);

test('a run moves the player along land legs at 1:1', () => {
  const s = J([act('Run', 50, 0)]);
  near(s, s.traveledKm, 50);
  assert.equal(s.position.legIndex, 0);
  near(s, s.position.lng, 50 / DEG, 1e-6);
  assert.equal(s.status, 'land');
  assert.equal(s.nextStop.id, 'b');
});

test('an activity is split over several legs and arrivals are recorded', () => {
  const s = J([act('Run', DEG + 10, 0)]);
  assert.equal(s.position.legIndex, 1);
  assert.deepEqual(s.visited, ['a', 'b']);
  assert.ok(s.events.some((e) => e.type === 'arrive' && e.stopId === 'b'));
  assert.ok(s.events.some((e) => e.type === 'country' && e.iso === 'BB'));
  assert.equal(s.activities[0].segments.length, 2);
});

test('every scale multiplies real km; a scale change recomputes the whole journey', () => {
  const runs = [act('Run', 1, 0), act('Run', 0.5, 1)];
  for (const sc of SCALES) {
    const s = J(runs, { scale: sc.multiplier });
    near(s, s.traveledKm, Math.min(1.5 * sc.multiplier, s.totalKm), 1e-6);
  }
  const before = J(runs, { scale: 10 });
  const after = J(runs, { scale: 25 });
  near(after, after.traveledKm, before.traveledKm * 2.5);
});

test('cycling off: only running counts on land. Cycling on: rides count 1:1 like running', () => {
  const acts = [act('Run', 10, 0), act('Ride', 40, 1), act('VirtualRide', 20, 2), act('GravelRide', 5, 3)];
  const off = J(acts, { countCycling: false });
  near(off, off.traveledKm, 10);
  assert.equal(off.activities.find((a) => a.sportType === 'Ride').reason, 'cycling-off');
  const on = J(acts, { countCycling: true });
  near(on, on.traveledKm, 75);
  near(on, on.bySport.ride, 65);
});

test('other sports never count; swims do not count on land', () => {
  const s = J([act('Walk', 5, 0), act('Hike', 10, 1), act('EBikeRide', 30, 2), act('Swim', 2, 3)], { countCycling: true });
  assert.equal(s.traveledKm, 0);
  assert.equal(s.activities.find((a) => a.sportType === 'EBikeRide').reason, 'sport-not-counted');
  const swim = s.activities.find((a) => a.sportType === 'Swim');
  assert.equal(swim.reason, 'not-on-land');
  assert.equal(swim.status, 'not-counted');
});

test('VirtualRun and VirtualRide can be switched off', () => {
  const acts = [act('VirtualRun', 10, 0), act('VirtualRide', 10, 1), act('Run', 1, 2)];
  near(J(acts, { countCycling: true }).traveledKm, 21);
  const s = J(acts, { countCycling: true, includeVirtualRun: false, includeVirtualRide: false });
  near(s.traveledKm, 1);
  assert.ok(s.activities.filter((a) => a.reason === 'virtual-off').length === 2);
});

test('an activity crossing the coast: land part at scale, sea part × ferry factor', () => {
  // 1:10, ferry ×3. Land A→B = DEG km. Run of (DEG/10 + 2) km: DEG/10 real reaches the coast,
  // remaining 2 real km × 10 × 3 = 60 map km on the ferry.
  const s = J([act('Run', DEG / 10 + 2, 0)], { scale: 10, ferryFactor: 3 });
  near(s, s.traveledKm, DEG + 60, 1e-6);
  assert.equal(s.status, 'sea');
  assert.equal(s.currentCrossing.mode, 'ferry');
  near(s, s.byMode.ferry, 60, 1e-6);
  assert.ok(s.events.some((e) => e.type === 'coast' && e.crossing === 'sea1'));
});

test('Legend 1:1 with ferry factor off: everything is true distance', () => {
  const s = J([act('Run', DEG + 5, 0)], { scale: 1, ferryFactor: 1 });
  near(s, s.traveledKm, DEG + 5);
});

test('swim mode: only swims count at sea, 1:1 × scale', () => {
  const acts = [act('Run', DEG, 0), act('Swim', 3, 1), act('Run', 5, 2)];
  const s = J(acts, { seaDefault: 'swim', scale: 2 }); // run DEG real → 2*DEG map: reaches coast with DEG left over
  // first run: DEG/2 real used on land, DEG/2 parked (doesn't count while swimming)
  const first = s.activities.find((a) => a.realKm === DEG);
  near(s, first.harbourKm, DEG / 2);
  assert.equal(first.status, 'harbour');
  near(s, s.currentCrossing.doneKm, 6); // swim 3 km × 2
  near(s, s.sea.swimRealKm, 3);
  assert.equal(s.harbour.length, 2); // run km waiting at the harbour (first run + last run)
});

test('switching ferry ↔ swim mid-crossing keeps progress', () => {
  const acts = [act('Run', DEG, 0), act('Run', 30, 1), act('Swim', 10, 3)];
  const choices = [{ legId: 'sea1', mode: 'swim', changedAt: at(2) }];
  const s = J(acts, { seaDefault: 'ferry', scale: 1, ferryFactor: 3 }, choices);
  near(s, s.currentCrossing.doneKm, 90 + 10); // 30×3 by ferry, then 10 swum
  assert.equal(s.currentCrossing.mode, 'swim');
  assert.ok(s.events.some((e) => e.type === 'mode' && e.mode === 'swim' && e.from === 'ferry'));
  // and back to ferry later
  const s2 = J([...acts, act('Run', 5, 5)], { seaDefault: 'ferry', ferryFactor: 3 }, [...choices, { legId: 'sea1', mode: 'ferry', changedAt: at(4) }]);
  near(s2, s2.currentCrossing.doneKm, 100 + 15);
});

test('"Ask me": km reaching the coast are parked as Harbour km and used once a mode is chosen', () => {
  const acts = [act('Run', DEG + 20, 0)];
  const waiting = J(acts, { seaDefault: 'ask' });
  assert.equal(waiting.status, 'awaiting-choice');
  near(waiting, waiting.traveledKm, DEG);
  near(waiting, waiting.harbour[0].realKm, 20);
  assert.equal(waiting.activities[0].status, 'harbour');

  const ferry = J(acts, { seaDefault: 'ask', ferryFactor: 3 }, [{ legId: 'sea1', mode: 'ferry', changedAt: at(1) }]);
  near(ferry, ferry.traveledKm, DEG + 60);
  assert.equal(ferry.harbour.length, 0);
  assert.equal(ferry.activities[0].status, 'counted');
  assert.ok(ferry.activities[0].segments.at(-1).fromHarbour);

  // choosing swim: run km stay in the harbour, visible but unused
  const swim = J(acts, { seaDefault: 'ask' }, [{ legId: 'sea1', mode: 'swim', changedAt: at(1) }]);
  near(swim, swim.traveledKm, DEG);
  near(swim, swim.harbour[0].realKm, 20);
});

test('Harbour km that never count are reported as unused when the crossing is finished', () => {
  const acts = [act('Run', DEG + 20, 0), act('Swim', 2 * DEG + 1, 2)];
  const s = J(acts, { seaDefault: 'ask' }, [{ legId: 'sea1', mode: 'swim', changedAt: at(1) }]);
  assert.equal(s.harbour.length, 0);
  assert.equal(s.unusedHarbour.length, 1);
  near(s, s.unusedHarbour[0].realKm, 20);
  const run = s.activities.find((a) => a.sportType === 'Run');
  assert.equal(run.status, 'partial'); // its land part counted, the parked 20 km were never used
  near(run.unusedKm, 20);
  assert.equal(run.reason, 'harbour-unused');
  assert.equal(s.sea.swum, 1);
  assert.equal(s.byCrossing, undefined);
  assert.equal(s.sea.byCrossing.sea1, 'swim');
  // the 1 km left of the swim lands on C and does not count on land
  const swim = s.activities.find((a) => a.sportType === 'Swim');
  near(s, swim.unusedKm, 1);
  assert.equal(swim.reason, 'not-on-land');
});

test('mixed crossing is classified as mixed', () => {
  const acts = [act('Run', DEG + 100, 0), act('Swim', 2 * DEG, 2)];
  const s = J(acts, { seaDefault: 'ferry' }, [{ legId: 'sea1', mode: 'swim', changedAt: at(1) }]);
  assert.equal(s.sea.byCrossing.sea1, 'mixed');
  assert.equal(s.sea.mixed, 1);
});

test('the journey finishes back at the start; later activities do not count', () => {
  const total = 4 * DEG + 0; // A→B (1°) + B→S→C (2°) + C→A (3°) = 6° total
  const s = J([act('Run', 6 * DEG + 5, 0), act('Run', 3, 1)], { seaDefault: 'ferry' });
  assert.equal(s.finished, true);
  assert.equal(s.status, 'finished');
  near(s, s.traveledKm, s.totalKm);
  assert.ok(s.finishedAt);
  assert.equal(s.activities.find((a) => a.realKm === 3).reason, 'journey-complete');
  assert.deepEqual(s.visited, ['a', 'b', 'c', 'a']);
  assert.ok(total > 0);
});

test('activities before the start date are ignored', () => {
  const s = J([act('Run', 10, 0), act('Run', 5, 10)], { startDate: '2027-01-05' });
  near(s, s.traveledKm, 5);
  assert.equal(s.activities.find((a) => a.realKm === 10).reason, 'before-start');
});

test('dedup: the last version of an activity wins; deleted activities are removed', () => {
  const s = J([act('Run', 10, 0, { id: 7 }), act('Run', 12, 0, { id: 7 }), act('Run', 3, 1, { id: 8 }), act('Run', 3, 1, { id: 8, deleted: true })]);
  near(s, s.traveledKm, 12);
  assert.equal(s.activities.length, 1);
});

test('deterministic: input order does not matter', () => {
  const acts = [act('Run', DEG, 0), act('Ride', 40, 1), act('Swim', 2, 2), act('Run', 10, 3), act('Run', 7, 4)];
  const choices = [{ legId: 'sea1', mode: 'swim', changedAt: at(2, 6) }, { legId: 'sea1', mode: 'ferry', changedAt: at(3, 6) }];
  const settings = { countCycling: true, seaDefault: 'ask', scale: 5, ferryFactor: 3 };
  const a = J(acts, settings, choices);
  const b = J([...acts].reverse(), settings, [...choices].reverse());
  assert.deepEqual(a, b);
});

test('start from any city in both directions on the World Tour', () => {
  const run = [act('Run', 300, 0)];
  for (const city of worldTour.stops.filter((s) => s.startable)) {
    for (const direction of ['east', 'west']) {
      const s = J(run, { startStopId: city.id, direction, seaDefault: 'ferry', ferryFactor: 3 }, [], worldTour);
      const { legs } = buildLegs(worldTour, city.id, direction);
      assert.equal(s.legs[0].from.id, city.id);
      assert.ok(s.traveledKm >= 300 - 1e-6, `${city.id} ${direction}`);
      assert.equal(s.legs.length, legs.length);
    }
  }
  const west = J(run, { startStopId: 'copenhagen', direction: 'west' }, [], worldTour);
  assert.equal(west.visited[1], 'odense');
});

test('Pacific crossing over the date line: position stays valid', () => {
  // Start in Tokyo eastbound with a ferry: 2,000 real km × 1 × 3 lands mid-Pacific past 180°
  const s = J([act('Run', 2000, 0)], { startStopId: 'tokyo', direction: 'east', seaDefault: 'ferry', ferryFactor: 3 }, [], worldTour);
  assert.equal(s.status, 'sea');
  assert.equal(s.currentCrossing.id, 'pacific-west');
  assert.ok(s.position.lng >= -180 && s.position.lng <= 180);
  assert.ok(s.position.lng < 0, 'past the date line');
});

test('track: travelled spans are contiguous and tagged land/ferry/swim', () => {
  const acts = [act('Run', DEG + 10, 0), act('Swim', 20, 2)];
  const s = J(acts, { ferryFactor: 3 }, [{ legId: 'sea1', mode: 'swim', changedAt: at(1) }]);
  assert.deepEqual(s.track.map((t) => t.mode), ['land', 'ferry', 'swim']);
  near(s.track[0].toKm, DEG); near(s.track[1].toKm, DEG + 30); near(s.track[2].toKm, DEG + 50);
  near(s.track.at(-1).toKm, s.traveledKm);
});
