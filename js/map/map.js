// Leaflet map setup. Leaflet is loaded as a classic script (vendor/), so it is
// available as the global L.
import { CONFIG } from '../config.js';

const L = globalThis.L;
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const isDark = () => document.documentElement.dataset.theme === 'dark' ||
  (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);

export function createMap(el, { land }) {
  const map = L.map(el, {
    preferCanvas: true,
    worldCopyJump: false,
    zoomControl: false,
    zoomSnap: 0.25,
    minZoom: 1,
    maxBounds: [[-85, -200], [85, 200]],
    maxBoundsViscosity: 0.8,
    attributionControl: true,
  });
  map.attributionControl.setPrefix(false);
  L.control.zoom({ position: 'topleft' }).addTo(map);

  const { tiles } = CONFIG;
  if (tiles.key) {
    const url = (isDark() && tiles.darkUrl ? tiles.darkUrl : tiles.url).replace('{key}', tiles.key);
    L.tileLayer(url, { noWrap: true, maxZoom: tiles.maxZoom, attribution: tiles.attribution, bounds: [[-85, -180], [85, 180]] }).addTo(map);
  } else {
    // Built-in offline world map: Natural Earth land (public domain)
    el.classList.add('offline-base');
    L.geoJSON(land, {
      interactive: false,
      style: () => ({ color: css('--land-edge'), weight: 0.8, fillColor: css('--land'), fillOpacity: 1 }),
    }).addTo(map);
    map.attributionControl.addAttribution('<a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a>');
  }
  map.setView([30, 20], 2);
  return map;
}

export function fitWorld(map, { animate = true } = {}) {
  map.fitBounds([[-58, -180], [75, 180]], { animate: animate && !matchMedia('(prefers-reduced-motion: reduce)').matches });
}
