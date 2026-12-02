import fs from 'node:fs';
export const worldTour = JSON.parse(fs.readFileSync(new URL('../data/routes/world-tour.json', import.meta.url)));
const DEG = 111.19492664455873; // km per degree on the equator with R = 6371

// Tiny loop on the equator: A → B → [S] → C → back to A. 1° ≈ 111.195 km.
export const mini = {
  id: 'mini', stops: [
    { id: 'a', name: 'A', type: 'city', iso: 'AA', country: 'Aland', lat: 0, lng: 0, startable: true },
    { id: 'b', name: 'B', type: 'city', iso: 'BB', country: 'Bland', lat: 0, lng: 1, startable: true },
    { id: 's', name: 'S', type: 'sea', lat: 0, lng: 2, crossing: 'sea1', crossingName: 'Test Sea', waterKind: 'sea' },
    { id: 'c', name: 'C', type: 'city', iso: 'CC', country: 'Cland', lat: 0, lng: 3, startable: true },
  ],
};
export { DEG };
let n = 0;
export function act(sport, km, day, extra = {}) {
  const t = new Date(Date.UTC(2027, 0, 1) + day * 86400000 + 8 * 3600000).toISOString().replace('.000', '');
  return { id: extra.id ?? ++n, sport_type: sport, start_date: t, start_date_local: t, distance: km * 1000, moving_time: 3600, total_elevation_gain: 0, ...extra };
}
export const at = (day, h = 12) => new Date(Date.UTC(2027, 0, 1) + day * 86400000 + h * 3600000).toISOString();
export const base = { startStopId: 'a', direction: 'east', countCycling: false, seaDefault: 'ferry', scale: 1, ferryFactor: 1 };
import assert from 'node:assert/strict';
/** near(a, b, eps) – also accepts a leading context argument: near(ctx, a, b, eps). */
export function near(...args) {
  if (typeof args[0] !== 'number') args.shift();
  const [a, b, eps = 1e-6] = args;
  assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
}
