// Turns a route definition (stops in eastbound order, closed loop) into an
// ordered list of legs for a given start stop and direction.
import { haversineKm, interpolateGreatCircle } from '../core/geo.js';

/**
 * @returns {{
 *   legs: Array<{index,from,to,km,startKm,kind:'land'|'sea',crossing:string|null}>,
 *   crossings: Record<string, {id,name,waterKind,body,legIndices:number[],km,from,to}>,
 *   totalKm:number, landKm:number, seaKm:number
 * }}
 */
export function buildLegs(route, startStopId, direction = 'east') {
  const stops = route.stops;
  const n = stops.length;
  const i0 = stops.findIndex((s) => s.id === startStopId);
  if (i0 < 0) throw new Error(`Unknown start stop: ${startStopId}`);
  if (stops[i0].type === 'sea') throw new Error('Cannot start at sea');
  if (direction !== 'east' && direction !== 'west') throw new Error(`Bad direction: ${direction}`);

  const order = [];
  for (let k = 0; k <= n; k++) {
    const idx = direction === 'east' ? (i0 + k) % n : (((i0 - k) % n) + n) % n;
    order.push(stops[idx]);
  }

  const legs = [];
  const crossings = {};
  let startKm = 0;
  let landKm = 0;
  let seaKm = 0;
  for (let i = 0; i < n; i++) {
    const from = order[i];
    const to = order[i + 1];
    const km = haversineKm(from, to);
    const isSea = from.type === 'sea' || to.type === 'sea';
    const crossing = isSea ? (from.type === 'sea' ? from.crossing : to.crossing) : null;
    legs.push({ index: i, from, to, km, startKm, kind: isSea ? 'sea' : 'land', crossing });
    startKm += km;
    if (isSea) {
      seaKm += km;
      const seaStop = from.type === 'sea' ? from : to;
      const c = (crossings[crossing] ??= {
        id: crossing,
        name: seaStop.crossingName,
        waterKind: seaStop.waterKind,
        body: seaStop.body,
        wiki: seaStop.wiki,
        legIndices: [],
        km: 0,
        from,
        to,
      });
      c.legIndices.push(i);
      c.km += km;
      c.to = to;
    } else {
      landKm += km;
    }
  }
  return { legs, crossings, totalKm: startKm, landKm, seaKm };
}

/** Lat/lng at a given distance (map km) along the leg list. */
export function positionAt(legs, km) {
  if (km <= 0) return { ...pick(legs[0].from), legIndex: 0, kmInLeg: 0 };
  for (const leg of legs) {
    if (km < leg.startKm + leg.km) {
      const kmInLeg = km - leg.startKm;
      return { ...interpolateGreatCircle(leg.from, leg.to, kmInLeg / leg.km), legIndex: leg.index, kmInLeg };
    }
  }
  const last = legs[legs.length - 1];
  return { ...pick(last.to), legIndex: legs.length, kmInLeg: 0 };
}

/** Points along the legs between two distances (map km), densified every ~stepKm. */
export function pathBetween(legs, fromKm, toKm, stepKm = 40) {
  const pts = [];
  for (const leg of legs) {
    const a = Math.max(fromKm, leg.startKm);
    const b = Math.min(toKm, leg.startKm + leg.km);
    if (b <= a) continue;
    const n = Math.max(1, Math.ceil((b - a) / stepKm));
    for (let i = pts.length ? 1 : 0; i <= n; i++) {
      const km = a + ((b - a) * i) / n - leg.startKm;
      pts.push(interpolateGreatCircle(leg.from, leg.to, km / leg.km));
    }
  }
  return pts;
}

const pick = (s) => ({ lat: s.lat, lng: s.lng });
