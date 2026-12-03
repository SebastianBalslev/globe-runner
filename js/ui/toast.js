// Small, polite status messages.
import { h } from './dom.js';

let el;
let timer;
export function toast(message, { action, onAction, duration = 5000, tone = 'info' } = {}) {
  if (!el) {
    el = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite', hidden: true });
    document.body.append(el);
  }
  clearTimeout(timer);
  el.className = `toast ${tone}`;
  el.replaceChildren(h('span', {}, message));
  if (action) {
    const b = h('button', { class: 'toast-action', type: 'button' }, action);
    b.addEventListener('click', () => { el.hidden = true; onAction?.(); });
    el.append(b);
  }
  el.hidden = false;
  if (duration) timer = setTimeout(() => (el.hidden = true), duration);
}
