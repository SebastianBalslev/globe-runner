// Strava brand elements. With CONFIG.stravaBrandAssets the official files in
// icons/strava/ are used (required by Strava's brand guidelines before going public).
import { CONFIG } from '../config.js';
import { h } from './dom.js';

export function connectButton(label, { disabled = false } = {}) {
  const content = CONFIG.stravaBrandAssets
    ? h('img', { src: 'icons/strava/btn_strava_connectwith_orange.svg', alt: label, height: 48 })
    : label;
  return h('button', { class: `strava-connect${CONFIG.stravaBrandAssets ? ' asset' : ''}`, type: 'button', disabled }, content);
}
