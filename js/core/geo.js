// Geodesy helpers. Pure functions, no dependencies (runs in browser and Node).
export const EARTH_RADIUS_KM = 6371;

const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

/** Normalise a longitude to [-180, 180). */
export function normLng(lng) {
  if (lng >= -180 && lng < 180) return lng;
  const x = ((((lng + 180) % 360) + 360) % 360) - 180;
  return Object.is(x, -0) ? 0 : x;
}

/** Great-circle distance in km (haversine, R = 6371 km). */
export function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point at fraction f (0..1) along the great circle from a to b. */
export function interpolateGreatCircle(a, b, f) {
  if (f <= 0) return { lat: a.lat, lng: normLng(a.lng) };
  if (f >= 1) return { lat: b.lat, lng: normLng(b.lng) };
  const φ1 = toRad(a.lat), λ1 = toRad(a.lng);
  const φ2 = toRad(b.lat), λ2 = toRad(b.lng);
  const δ = haversineKm(a, b) / EARTH_RADIUS_KM;
  if (δ < 1e-12) return { lat: a.lat, lng: normLng(a.lng) };
  const A = Math.sin((1 - f) * δ) / Math.sin(δ);
  const B = Math.sin(f * δ) / Math.sin(δ);
  const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
  const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
  const z = A * Math.sin(φ1) + B * Math.sin(φ2);
  return {
    lat: toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))),
    lng: normLng(toDeg(Math.atan2(y, x))),
  };
}

/** Densify a great-circle arc into points roughly every `stepKm` (min 2 points). */
export function greatCirclePoints(a, b, stepKm = 50) {
  const d = haversineKm(a, b);
  const n = Math.max(1, Math.ceil(d / stepKm));
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(interpolateGreatCircle(a, b, i / n));
  return pts;
}

/**
 * Make longitudes continuous (no jump > 180° between consecutive points),
 * e.g. [170, -175] -> [170, 185]. Useful for animation along a path.
 */
export function unwrapLongitudes(points) {
  if (!points.length) return [];
  const out = [{ ...points[0] }];
  for (let i = 1; i < points.length; i++) {
    const prev = out[i - 1].lng;
    let lng = points[i].lng;
    while (lng - prev > 180) lng -= 360;
    while (lng - prev < -180) lng += 360;
    out.push({ ...points[i], lng });
  }
  return out;
}

/**
 * Split a polyline wherever it crosses the antimeridian, inserting points at
 * ±180 so each part can be drawn on a single world copy without a stroke
 * across the whole map. Returns an array of point arrays (lng in [-180,180]).
 */
export function splitAtAntimeridian(points) {
  if (points.length < 2) return [points.map((p) => ({ lat: p.lat, lng: normLng(p.lng) }))];
  const parts = [];
  let cur = [{ lat: points[0].lat, lng: normLng(points[0].lng) }];
  for (let i = 1; i < points.length; i++) {
    const a = cur[cur.length - 1];
    const b = { lat: points[i].lat, lng: normLng(points[i].lng) };
    const d = b.lng - a.lng;
    if (Math.abs(d) > 180) {
      // crossing: a.lng and b.lng on opposite sides
      const edgeA = a.lng > 0 ? 180 : -180;
      const bUnwrapped = b.lng + (a.lng > 0 ? 360 : -360);
      const t = (edgeA - a.lng) / (bUnwrapped - a.lng);
      const lat = a.lat + (b.lat - a.lat) * t;
      cur.push({ lat, lng: edgeA });
      parts.push(cur);
      cur = [{ lat, lng: -edgeA }, b];
    } else {
      cur.push(b);
    }
  }
  parts.push(cur);
  return parts;
}

/** Signed longitude difference b - a in (-180, 180]. Positive = eastward. */
export function lngDelta(a, b) {
  let d = normLng(b - a);
  if (d === -180) d = 180;
  return d;
}

/** Midpoint of the great circle a→b. */
export const midpoint = (a, b) => interpolateGreatCircle(a, b, 0.5);
