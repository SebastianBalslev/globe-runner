// Moves the player marker along the route after a sync, with the camera following.
import { unwrapLongitudes, normLng } from '../core/geo.js';

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

/** Cumulative screen-independent distances so the speed is even. */
function cumulative(pts) {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i].lat - pts[i - 1].lat, pts[i].lng - pts[i - 1].lng));
  return d;
}

function pointAt(pts, cum, f) {
  const target = f * cum[cum.length - 1];
  let i = 1;
  while (i < cum.length - 1 && cum[i] < target) i++;
  const seg = cum[i] - cum[i - 1] || 1;
  const k = Math.min(1, Math.max(0, (target - cum[i - 1]) / seg));
  return { lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * k, lng: pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * k };
}

/**
 * @param {L.Map} map
 * @param {L.Marker} marker
 * @param {Array<{lat,lng}>} points  path from old to new position
 * @param {{durationMs?:number, follow?:boolean, zoom?:number}} opts
 */
export function animateAlong(map, marker, points, { durationMs = 3000, follow = true, zoom } = {}) {
  return new Promise((resolve) => {
    const end = points[points.length - 1];
    if (!end) return resolve();
    const finish = () => {
      const p = { lat: end.lat, lng: normLng(end.lng) };
      marker.setLatLng([p.lat, p.lng]);
      if (follow) map.setView([p.lat, p.lng], map.getZoom(), { animate: false });
      resolve();
    };
    if (reduceMotion() || points.length < 2) {
      finish();
      return;
    }
    const pts = unwrapLongitudes(points);
    const cum = cumulative(pts);
    if (follow) map.setView([pts[0].lat, pts[0].lng], zoom ?? Math.max(map.getZoom(), 4), { animate: false });
    const t0 = performance.now();
    const step = (now) => {
      const f = Math.min(1, (now - t0) / durationMs);
      const p = pointAt(pts, cum, ease(f));
      marker.setLatLng([p.lat, p.lng]);
      if (follow) map.panTo([p.lat, p.lng], { animate: false });
      if (f < 1) requestAnimationFrame(step);
      else finish();
    };
    requestAnimationFrame(step);
  });
}

/** Duration from the distance moved: 1.5–6 s. */
export const durationFor = (gainedKm) => Math.round(Math.min(6000, Math.max(1500, 1500 + Math.sqrt(Math.max(0, gainedKm)) * 120)));
