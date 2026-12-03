// Vintage passport stamps as SVG strings, generated from a code and a date.
// Pure functions (no DOM), so they are easy to test.

const INKS = ['#7a2333', '#2f4f7f', '#2f6f4f', '#6b3f86', '#8a5a14', '#1f5f6b', '#9a3b1e'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Small deterministic hash so each country always gets the same look. */
export function hash(str) {
  let h = 2166136261;
  for (const ch of String(str)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const stampDate = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return `${String(x.getUTCDate()).padStart(2, '0')} ${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
};

/**
 * Country stamp. Shapes: round, oval, rectangle, octagon (chosen by hash).
 * @param {{iso:string, country:string, date?:string, label?:string}} o
 */
export function countryStamp({ iso, country, date, label = 'ARRIVED' }) {
  const h = hash(iso);
  const ink = INKS[h % INKS.length];
  const shape = ['round', 'oval', 'rect', 'octagon'][(h >> 3) % 4];
  const rot = ((h >> 6) % 17) - 8;
  const id = `st-${esc(iso)}-${h % 1000}`;
  const name = esc(String(country).toUpperCase());
  const dt = esc(stampDate(date));
  const code = esc(iso);
  let body;
  if (shape === 'round' || shape === 'oval') {
    const rx = shape === 'round' ? 54 : 62;
    const ry = shape === 'round' ? 54 : 46;
    body = `
      <ellipse cx="64" cy="64" rx="${rx}" ry="${ry}" fill="none" stroke="${ink}" stroke-width="3"/>
      <ellipse cx="64" cy="64" rx="${rx - 7}" ry="${ry - 7}" fill="none" stroke="${ink}" stroke-width="1.2"/>
      <path id="${id}" d="M ${64 - rx + 13} 64 A ${rx - 13} ${ry - 13} 0 0 1 ${64 + rx - 13} 64" fill="none"/>
      <text font-size="${name.length > 13 ? 7 : name.length > 9 ? 8.5 : 10}" font-weight="700" letter-spacing="${name.length > 9 ? 0.8 : 1.5}" fill="${ink}" text-anchor="middle"><textPath href="#${id}" startOffset="50%">${name}</textPath></text>
      <text x="64" y="72" font-size="22" font-weight="800" fill="${ink}" text-anchor="middle" font-family="Georgia, serif">${code}</text>
      <text x="64" y="88" font-size="8" font-weight="700" fill="${ink}" text-anchor="middle" letter-spacing="1">${dt}</text>
      <text x="64" y="${64 + ry - 12}" font-size="7" fill="${ink}" text-anchor="middle" letter-spacing="2">${esc(label)}</text>`;
  } else if (shape === 'rect') {
    body = `
      <rect x="10" y="22" width="108" height="84" rx="6" fill="none" stroke="${ink}" stroke-width="3"/>
      <rect x="16" y="28" width="96" height="72" rx="3" fill="none" stroke="${ink}" stroke-width="1.2" stroke-dasharray="3 2"/>
      <text x="64" y="44" font-size="${name.length > 14 ? 8 : 10}" font-weight="700" fill="${ink}" text-anchor="middle" letter-spacing="1.5">${name}</text>
      <text x="64" y="70" font-size="22" font-weight="800" fill="${ink}" text-anchor="middle" font-family="Georgia, serif">${code}</text>
      <text x="64" y="84" font-size="8" font-weight="700" fill="${ink}" text-anchor="middle" letter-spacing="1">${dt}</text>
      <text x="64" y="95" font-size="7" fill="${ink}" text-anchor="middle" letter-spacing="2">${esc(label)}</text>`;
  } else {
    const pts = Array.from({ length: 8 }, (_, i) => {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      return `${(64 + 56 * Math.cos(a)).toFixed(1)},${(64 + 56 * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
    body = `
      <polygon points="${pts}" fill="none" stroke="${ink}" stroke-width="3"/>
      <circle cx="64" cy="64" r="40" fill="none" stroke="${ink}" stroke-width="1.2"/>
      <text x="64" y="50" font-size="${name.length > 12 ? 7 : 9}" font-weight="700" fill="${ink}" text-anchor="middle" letter-spacing="1">${name}</text>
      <text x="64" y="73" font-size="22" font-weight="800" fill="${ink}" text-anchor="middle" font-family="Georgia, serif">${code}</text>
      <text x="64" y="86" font-size="8" font-weight="700" fill="${ink}" text-anchor="middle">${dt}</text>`;
  }
  return `<svg class="stamp-svg" viewBox="0 0 128 128" role="img" aria-label="${esc(country)} ${dt}" xmlns="http://www.w3.org/2000/svg"><g transform="rotate(${rot} 64 64)" font-family="ui-sans-serif, system-ui, sans-serif" opacity="0.88">${body}</g></svg>`;
}

/**
 * Sea stamp: a wave badge, "CROSSED BY FERRY" / "CROSSED BY SWIMMING".
 * @param {{id:string, name:string, how:'ferry'|'swim'|'mixed', date?:string}} o
 */
export function seaStamp({ id, name, how, date }) {
  const h = hash(id);
  const ink = how === 'swim' ? '#0a6f9e' : how === 'mixed' ? '#3f4f8f' : '#2f4f7f';
  const rot = ((h >> 4) % 13) - 6;
  const label = { ferry: 'CROSSED BY FERRY', swim: 'CROSSED BY SWIMMING', mixed: 'FERRY + SWIM' }[how] ?? 'CROSSED';
  const nm = esc(String(name).replace(/ \(.*\)$/, '').toUpperCase());
  return `<svg class="stamp-svg" viewBox="0 0 128 128" role="img" aria-label="${esc(name)} – ${label}" xmlns="http://www.w3.org/2000/svg"><g transform="rotate(${rot} 64 64)" font-family="ui-sans-serif, system-ui, sans-serif" opacity="0.88">
    <rect x="8" y="26" width="112" height="76" rx="38" fill="none" stroke="${ink}" stroke-width="3"/>
    <path d="M18 74 q8 -8 16 0 t16 0 t16 0 t16 0 t16 0 t16 0" fill="none" stroke="${ink}" stroke-width="2"/>
    <path d="M22 82 q7 -6 14 0 t14 0 t14 0 t14 0 t14 0 t14 0" fill="none" stroke="${ink}" stroke-width="1.2"/>
    <text x="64" y="46" font-size="${nm.length > 16 ? 7 : 9}" font-weight="700" fill="${ink}" text-anchor="middle" letter-spacing="1">${nm}</text>
    <text x="64" y="62" font-size="${how === 'swim' ? 7 : 7.5}" font-weight="800" fill="${ink}" text-anchor="middle" letter-spacing="1">${label}</text>
    <text x="64" y="96" font-size="7" font-weight="700" fill="${ink}" text-anchor="middle">${esc(stampDate(date))}</text>
  </g></svg>`;
}
