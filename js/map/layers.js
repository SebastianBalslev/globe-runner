// Draws the route, the travelled track, stops and the player on the map.
//   land: solid · ferry: dashed · swim: wavy · remaining route: faint
import { pathBetween } from '../game/route.js';
import { splitAtAntimeridian, midpoint } from '../core/geo.js';
import { flag } from '../core/format.js';

const L = globalThis.L;
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const ll = (pts) => pts.map((p) => [p.lat, p.lng]);

/** Plain polylines for a path, split at the antimeridian. */
function line(points, style) {
  return splitAtAntimeridian(points).map((part) => L.polyline(ll(part), { interactive: false, ...style }));
}

/**
 * A wavy line: a sine wave along the path in screen pixels, rebuilt on zoom
 * so it looks the same at every zoom level.
 */
function wavy(points, style, { amplitude = 3, wavelength = 16 } = {}) {
  const parts = splitAtAntimeridian(points);
  const group = L.layerGroup();
  let map = null;
  const build = () => {
    group.clearLayers();
    const zoom = map.getZoom();
    for (const part of parts) {
      const px = part.map((p) => map.project([p.lat, p.lng], zoom));
      const out = [];
      let dist = 0;
      for (let i = 0; i < px.length - 1; i++) {
        const a = px[i];
        const b = px[i + 1];
        const len = a.distanceTo(b);
        if (len === 0) continue;
        const nx = -(b.y - a.y) / len;
        const ny = (b.x - a.x) / len;
        const steps = Math.max(1, Math.ceil(len / 2));
        for (let k = 0; k < steps; k++) {
          const f = k / steps;
          const d = dist + f * len;
          const off = amplitude * Math.sin((2 * Math.PI * d) / wavelength);
          out.push(map.unproject([a.x + (b.x - a.x) * f + nx * off, a.y + (b.y - a.y) * f + ny * off], zoom));
        }
        dist += len;
      }
      if (px.length) out.push(map.unproject(px[px.length - 1], zoom));
      L.polyline(out, { interactive: false, ...style }).addTo(group);
    }
  };
  group.on('add', (e) => {
    map = e.target._map ?? group._map;
    build();
    map.on('zoomend', build);
  });
  group.on('remove', () => map?.off('zoomend', build));
  return [group];
}

const TRACK = {
  land: (pts) => line(pts, { color: css('--track-land'), weight: 4, opacity: 0.95, lineCap: 'round' }),
  ferry: (pts) => line(pts, { color: css('--track-ferry'), weight: 4, opacity: 0.95, dashArray: '9 7', lineCap: 'butt' }),
  swim: (pts) => wavy(pts, { color: css('--track-swim'), weight: 3, opacity: 0.95, lineCap: 'round' }),
};
const REMAINING = {
  land: (pts) => line(pts, { color: css('--route-land'), weight: 2, opacity: 0.8, dashArray: '4 6' }),
  ferry: (pts) => line(pts, { color: css('--route-sea'), weight: 2, opacity: 0.7, dashArray: '9 7' }),
  swim: (pts) => wavy(pts, { color: css('--route-sea'), weight: 1.6, opacity: 0.7 }, { amplitude: 2.5, wavelength: 14 }),
  ask: (pts) => line(pts, { color: css('--route-sea'), weight: 2, opacity: 0.8, dashArray: '1 6', lineCap: 'round' }),
};
const MODE_ICON = { ferry: '⛴️', swim: '🏊', ask: '❓' };

/** Planned mode for a crossing: the current choice, else the journey default. */
export function plannedMode(state, crossingId) {
  return state.modes[crossingId] ?? (state.settings.seaDefault === 'ask' ? 'ask' : state.settings.seaDefault);
}

export function drawJourney(map, state, { onStopClick, onCrossingClick } = {}) {
  const group = L.layerGroup();
  const add = (layers) => layers.forEach((l) => l.addTo(group));
  const { legs, traveledKm, track, crossings } = state;

  // remaining route, leg by leg (merging consecutive legs of the same style)
  let span = null;
  const flush = () => {
    if (span) add(REMAINING[span.style](pathBetween(legs, span.from, span.to)));
    span = null;
  };
  for (const leg of legs) {
    const end = leg.startKm + leg.km;
    if (end <= traveledKm) continue;
    const style = leg.kind === 'land' ? 'land' : plannedMode(state, leg.crossing);
    const from = Math.max(traveledKm, leg.startKm);
    if (span && span.style === style && Math.abs(span.to - from) < 1e-6) span.to = end;
    else {
      flush();
      span = { style, from, to: end };
    }
  }
  flush();

  // travelled track
  for (const s of track) add(TRACK[s.mode](pathBetween(legs, s.fromKm, s.toKm)));

  // crossing badges: how each finished sea was crossed (+ the current one)
  for (const c of Object.values(crossings)) {
    const done = state.sea.byCrossing[c.id];
    if (!done && state.currentCrossing?.id !== c.id) continue;
    const mode = done ? (done === 'mixed' ? 'mixed' : done) : plannedMode(state, c.id);
    const mid = midpoint(c.from, c.to);
    const icon = L.divIcon({ className: `crossing-badge${done ? ' done' : ''}`, html: mode === 'mixed' ? '⛴️🏊' : MODE_ICON[mode], iconSize: mode === 'mixed' ? [46, 26] : [26, 26], iconAnchor: mode === 'mixed' ? [23, 13] : [13, 13] });
    const m = L.marker([mid.lat, mid.lng], { icon, keyboard: false, title: c.name });
    if (onCrossingClick) m.on('click', () => onCrossingClick(c));
    m.addTo(group);
  }

  // stops
  const visited = new Set(state.visited);
  for (const leg of legs) {
    const s = leg.from;
    if (s.type === 'sea') continue;
    const isVisited = visited.has(s.id);
    const isLandmark = s.type === 'landmark';
    const marker = L.circleMarker([s.lat, s.lng], {
      radius: isVisited ? 3.5 : isLandmark ? 4.5 : s.startable ? 5 : 3.5,
      weight: isVisited ? 1 : 1.5,
      color: isVisited ? css('--stamp') : css('--stop-edge'),
      fillColor: isVisited ? css('--stamp') : isLandmark ? css('--landmark') : css('--stop'),
      fillOpacity: isVisited ? 0.9 : 1,
    });
    marker.bindTooltip(`${flag(s.iso)} ${s.name}${isLandmark ? ' ★' : ''}${isVisited ? ' ✓' : ''}`, { direction: 'top', offset: [0, -4] });
    if (onStopClick) marker.on('click', () => onStopClick(s));
    marker.addTo(group);
  }
  group.addTo(map);
  return group;
}

const PLAYER_ICON = { land: '🏃', ride: '🚴', ferry: '⛴️', swim: '🏊', 'awaiting-choice': '⚓', finished: '🏁' };

export function playerIcon(state) {
  if (state.finished) return PLAYER_ICON.finished;
  if (state.status === 'awaiting-choice') return PLAYER_ICON['awaiting-choice'];
  if (state.status === 'sea') return PLAYER_ICON[state.currentCrossing.mode];
  const last = state.activities.find((a) => a.countedRealKm > 0);
  return last?.group === 'ride' ? PLAYER_ICON.ride : PLAYER_ICON.land;
}

export function drawPlayer(map, state, label) {
  const icon = L.divIcon({
    className: 'player-marker',
    html: `<span class="player-pulse"></span><span class="player-face" role="img" aria-label="${label}">${playerIcon(state)}</span>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
  return L.marker([state.position.lat, state.position.lng], { icon, keyboard: true, title: label, zIndexOffset: 1000 }).addTo(map);
}
