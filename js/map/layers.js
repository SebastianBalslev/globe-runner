// Draws the route, the travelled track, stops and the player on the map.
import { pathBetween } from '../game/route.js';
import { splitAtAntimeridian } from '../core/geo.js';
import { flag } from '../core/format.js';

const L = globalThis.L;
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const ll = (pts) => pts.map((p) => [p.lat, p.lng]);

/** Polylines for a path, split at the antimeridian so nothing crosses the whole map. */
function line(points, style) {
  return splitAtAntimeridian(points).map((part) => L.polyline(ll(part), { interactive: false, ...style }));
}

const TRACK_STYLE = {
  land: () => ({ color: css('--track-land'), weight: 4, opacity: 0.95, lineCap: 'round' }),
  ferry: () => ({ color: css('--track-ferry'), weight: 4, opacity: 0.95, dashArray: '8 7', lineCap: 'butt' }),
  swim: () => ({ color: css('--track-swim'), weight: 4, opacity: 0.95, dashArray: '2 6', lineCap: 'round' }),
};
const REMAINING_STYLE = {
  land: () => ({ color: css('--route-land'), weight: 2, opacity: 0.8, dashArray: '4 6' }),
  sea: () => ({ color: css('--route-sea'), weight: 2, opacity: 0.8, dashArray: '1 6', lineCap: 'round' }),
};

export function drawJourney(map, state, { onStopClick } = {}) {
  const group = L.layerGroup();
  const { legs, totalKm, traveledKm, track } = state;

  // remaining route, split by land/sea
  let spanStart = traveledKm;
  for (const leg of legs) {
    const end = leg.startKm + leg.km;
    if (end <= traveledKm) continue;
    const from = Math.max(spanStart, leg.startKm);
    line(pathBetween(legs, from, end), REMAINING_STYLE[leg.kind]()).forEach((l) => l.addTo(group));
    spanStart = end;
  }
  // travelled track
  for (const span of track) {
    line(pathBetween(legs, span.fromKm, span.toKm), TRACK_STYLE[span.mode]()).forEach((l) => l.addTo(group));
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
