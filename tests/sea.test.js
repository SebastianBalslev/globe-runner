import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withChoice, harbourAt } from '../js/ui/sea.js';

test('withChoice appends a timestamped choice and does not mutate', () => {
  const j = { id: 'j', legChoices: [] };
  const now = new Date('2026-12-01T10:00:00Z');
  const j2 = withChoice(j, 'baltic-sea', 'swim', now);
  assert.equal(j.legChoices.length, 0);
  assert.deepEqual(j2.legChoices, [{ legId: 'baltic-sea', mode: 'swim', changedAt: '2026-12-01T10:00:00.000Z' }]);
});

test('harbourAt sums waiting km per group for one crossing', () => {
  const state = { harbour: [
    { crossing: 'a', group: 'run', realKm: 5 },
    { crossing: 'a', group: 'swim', realKm: 2 },
    { crossing: 'b', group: 'run', realKm: 9 },
  ] };
  assert.deepEqual(harbourAt(state, 'a'), { run: 5, ride: 0, swim: 2, total: 7 });
});
