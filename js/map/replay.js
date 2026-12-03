// "Replay journey": the whole travelled track drawn again in about 20 seconds.
import { pathBetween } from '../game/route.js';
import { splitAtAntimeridian } from '../core/geo.js';
import { drawJourney } from './layers.js';

const L = globalThis.L;
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const STYLE = {
  land: () => ({ color: css('--track-land'), weight: 4, opacity: 0.95, lineCap: 'round' }),
  ferry: () => ({ color: css('--track-ferry'), weight: 4, opacity: 0.95, dashArray: '9 7' }),
  swim: () => ({ color: css('--track-swim'), weight: 4, opacity: 0.95, dashArray: '2 6', lineCap: 'round' }),
};

/** Date reached at each map km: cumulative map km of activities in time order. */
export function kmTimeline(state) {
  const acts = state.activities.filter((a) => a.gameKm > 0).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let km = 0;
  return acts.map((a) => ({ km: (km += a.gameKm), date: a.date }));
}

/**
 * @returns {{stop: () => void, done: Promise<void>}}
 */
export function replay(map, state, { durationMs = 20000, follow = true, onTick, makeMarker } = {}) {
  const base = { ...state, traveledKm: 0, track: [], visited: [state.legs[0].from.id], modes: {}, currentCrossing: null, sea: { ...state.sea, byCrossing: {} } };
  const group = L.layerGroup().addTo(map);
  const bg = drawJourney(map, base);
  const spans = state.track.map((s) => ({ ...s, pts: pathBetween(state.legs, s.fromKm, s.toKm, 25), line: null }));
  // km of each point, for partial drawing
  for (const s of spans) s.kms = s.pts.map((_, i) => s.fromKm + ((s.toKm - s.fromKm) * i) / Math.max(1, s.pts.length - 1));
  const timeline = kmTimeline(state);
  const marker = makeMarker(state.legs[0].from).addTo(group);
  const total = state.traveledKm;
  let raf = 0;
  let stopped = false;
  let resolve;
  const done = new Promise((r) => (resolve = r));
  const finish = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    group.remove();
    bg.remove();
    resolve();
  };
  if (total <= 0) {
    finish();
    return { stop: finish, done };
  }
  if (follow) map.setView([state.legs[0].from.lat, state.legs[0].from.lng], 3, { animate: false });
  const t0 = performance.now();
  let ti = 0;
  const step = (now) => {
    if (stopped) return;
    const f = Math.min(1, (now - t0) / durationMs);
    const km = f * total;
    let head = null;
    for (const s of spans) {
      if (s.fromKm > km) break;
      const n = s.kms.findIndex((k) => k > km);
      const upto = n < 0 ? s.pts.length : Math.max(1, n);
      const pts = s.pts.slice(0, upto);
      if (n > 0 && s.toKm > km) {
        const a = s.pts[n - 1];
        const b = s.pts[n];
        const k = (km - s.kms[n - 1]) / (s.kms[n] - s.kms[n - 1] || 1);
        pts.push({ lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k });
      }
      const parts = splitAtAntimeridian(pts).map((p) => p.map((q) => [q.lat, q.lng]));
      if (!s.line) s.line = L.polyline(parts, { interactive: false, ...STYLE[s.mode]() }).addTo(group);
      else s.line.setLatLngs(parts);
      head = pts[pts.length - 1];
    }
    if (head) {
      marker.setLatLng([head.lat, head.lng]);
      if (follow) map.panTo([head.lat, head.lng], { animate: false });
    }
    while (ti < timeline.length - 1 && timeline[ti].km < km) ti++;
    onTick?.({ f, km, date: timeline[ti]?.date ?? null });
    if (f < 1) raf = requestAnimationFrame(step);
    else setTimeout(finish, 1200);
  };
  raf = requestAnimationFrame(step);
  return { stop: finish, done };
}
