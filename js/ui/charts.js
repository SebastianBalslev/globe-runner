// Tiny SVG charts without a library: stacked columns, a share bar and a goal ring.
// Marks: ≤24px columns, 4px rounded top, 2px surface gaps between segments,
// hairline grid, legend + hover/focus tooltip + table view.
import { h } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  return el;
};

/** Clean tick step for a max value: 1, 2, 2.5, 5 × 10^n. */
export function niceStep(max, ticks = 4) {
  if (max <= 0) return 1;
  const raw = max / ticks;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = [1, 2, 2.5, 5, 10].find((x) => x * p >= raw);
  return m * p;
}

/** Path for a column segment; rounded top corners when `top`. */
function colPath(x, y, w, hgt, top) {
  if (hgt <= 0) return '';
  const r = top ? Math.min(4, w / 2, hgt) : 0;
  return `M${x},${y + hgt}V${y + r}${r ? `Q${x},${y} ${x + r},${y}` : ''}H${x + w - r}${r ? `Q${x + w},${y} ${x + w},${y + r}` : ''}V${y + hgt}Z`;
}

export function legend(items) {
  return h('ul', { class: 'legend' }, ...items.map((i) => h('li', {}, h('span', { class: 'swatch', style: `background:var(${i.color})`, 'aria-hidden': 'true' }), i.label)));
}

/**
 * @param {Array<object>} rows   [{key, label, run, ride, swim}]
 * @param {Array<{id, label, color}>} series  stack order bottom → top; color is a CSS var name
 * @param {{format:(n)=>string, ariaLabel:string, tableHead:string[]}} opts
 */
export function stackedColumns(rows, series, { format, ariaLabel, totalLabel = 'Total', periodLabel = 'Period' }) {
  const W = 340;
  const H = 180;
  const pad = { l: 34, r: 6, t: 10, b: 22 };
  const totals = rows.map((r) => series.reduce((x, s) => x + (r[s.id] || 0), 0));
  const max = Math.max(...totals, 0);
  const step = niceStep(max || 1);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const band = iw / rows.length;
  const bw = Math.min(24, band * 0.62);
  const y = (v) => pad.t + ih - (v / top) * ih;

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': ariaLabel });
  for (let v = 0; v <= top + 1e-9; v += step) {
    root.append(svg('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: v === 0 ? 'axis' : 'grid' }));
    const tx = svg('text', { x: pad.l - 6, y: y(v) + 3.5, class: 'tick', 'text-anchor': 'end' });
    tx.textContent = v >= 10000 ? `${Math.round(v / 1000)}K` : Math.round(v).toLocaleString('en-GB');
    root.append(tx);
  }
  const wrap = h('div', { class: 'chart-wrap' });
  const tip = h('div', { class: 'chart-tip', role: 'status', hidden: true });
  rows.forEach((r, i) => {
    const x = pad.l + band * i + (band - bw) / 2;
    let acc = 0;
    const stack = series.filter((s) => (r[s.id] || 0) > 0);
    stack.forEach((s, k) => {
      const v = r[s.id];
      const y0 = y(acc + v);
      const y1 = y(acc);
      const gap = k > 0 ? 2 : 0; // surface gap between segments
      root.append(svg('path', { d: colPath(x, y0, bw, y1 - y0 - gap, k === stack.length - 1), style: `fill:var(${s.color})` }));
      acc += v;
    });
    if (i % Math.ceil(rows.length / 6) === 0 || i === rows.length - 1) {
      const lx = svg('text', { x: x + bw / 2, y: H - 6, class: 'tick', 'text-anchor': 'middle' });
      lx.textContent = r.short ?? r.label;
      root.append(lx);
    }
    // hit target: the whole band, taller than the mark
    const hit = svg('rect', { x: pad.l + band * i, y: pad.t, width: band, height: ih, class: 'hit', tabindex: 0, 'aria-label': `${r.label}: ${format(totals[i])}` });
    const show = () => {
      tip.replaceChildren(h('strong', {}, r.label), ...series.filter((s) => r[s.id] > 0).map((s) => h('span', {}, h('i', { class: 'swatch', style: `background:var(${s.color})` }), `${s.label} ${format(r[s.id])}`)), h('span', { class: 'muted' }, `${totalLabel} ${format(totals[i])}`));
      tip.hidden = false;
      const left = ((pad.l + band * i + band / 2) / W) * 100;
      tip.style.left = `${Math.min(78, Math.max(4, left - 18))}%`;
      hit.classList.add('on');
    };
    const hide = () => {
      tip.hidden = true;
      hit.classList.remove('on');
    };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('focus', show);
    hit.addEventListener('blur', hide);
    hit.addEventListener('click', show);
    root.append(hit);
  });
  wrap.append(root, tip);

  const table = h('table', { class: 'data-table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, periodLabel), ...series.map((s) => h('th', { scope: 'col' }, s.label)), h('th', { scope: 'col' }, totalLabel))),
    h('tbody', {}, ...rows.map((r, i) => h('tr', {}, h('th', { scope: 'row' }, r.label), ...series.map((s) => h('td', {}, format(r[s.id] || 0))), h('td', {}, format(totals[i]))))));
  return { chart: wrap, table };
}

/** One horizontal 100% bar of shares with 2px gaps. items: [{id,label,color,value}] */
export function shareBar(items, { ariaLabel, format }) {
  const total = items.reduce((x, i) => x + i.value, 0);
  const bar = h('div', { class: 'share-bar', role: 'img', 'aria-label': ariaLabel });
  for (const i of items) {
    if (i.value <= 0) continue;
    bar.append(h('span', { class: 'share-seg', style: `flex:${i.value} 1 0;background:var(${i.color})`, title: `${i.label} ${format(i.value / total)}` }));
  }
  return h('div', {}, bar, h('ul', { class: 'legend' }, ...items.map((i) => h('li', {}, h('span', { class: 'swatch', style: `background:var(${i.color})`, 'aria-hidden': 'true' }), `${i.label} `, h('strong', {}, total ? format(i.value / total) : '0%')))));
}

/** Progress ring (0–1+), value text in the middle. */
export function ring(fraction, { label, center }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, fraction));
  const root = svg('svg', { viewBox: '0 0 84 84', class: 'ring', role: 'img', 'aria-label': label });
  root.append(svg('circle', { cx: 42, cy: 42, r, class: 'ring-track' }));
  root.append(svg('circle', { cx: 42, cy: 42, r, class: 'ring-value', 'stroke-dasharray': `${(c * f).toFixed(2)} ${c.toFixed(2)}`, transform: 'rotate(-90 42 42)' }));
  const t = svg('text', { x: 42, y: 47, 'text-anchor': 'middle', class: 'ring-text' });
  t.textContent = center;
  root.append(t);
  return root;
}
