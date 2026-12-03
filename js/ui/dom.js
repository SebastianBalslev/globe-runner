// Tiny DOM helpers (no framework).

/** h('div', {class: 'x', onclick}, 'text', child) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'hidden' || k === 'disabled' || k === 'checked') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

/**
 * Accessible radio group rendered as cards.
 * options: [{value, title, text?, icon?, extra?: Node[]}]
 */
export function radioCards(name, options, selected, onChange) {
  const group = h('div', { class: 'cards', role: 'radiogroup' });
  for (const o of options) {
    const input = h('input', { type: 'radio', name, value: o.value, class: 'sr-only' });
    input.checked = o.value === selected;
    input.addEventListener('change', () => input.checked && onChange(o.value));
    group.append(
      h('label', { class: 'card' },
        input,
        o.icon ? h('span', { class: 'card-icon', 'aria-hidden': 'true' }, o.icon) : null,
        h('span', { class: 'card-body' },
          h('strong', { class: 'card-title' }, o.title),
          o.text ? h('span', { class: 'card-text' }, o.text) : null,
          ...(o.extra ?? []))),
    );
  }
  return group;
}

/** Simple confirm dialog using <dialog>; resolves true/false. */
export function confirmDialog(message, okLabel, cancelLabel = 'Cancel') {
  return new Promise((resolve) => {
    const ok = h('button', { class: 'btn danger', value: 'ok' }, okLabel);
    const cancel = h('button', { class: 'btn ghost', value: 'cancel' }, cancelLabel);
    const dlg = h('dialog', { class: 'dialog paper' }, h('form', { method: 'dialog' }, h('p', {}, message), h('div', { class: 'dialog-actions' }, cancel, ok)));
    document.body.append(dlg);
    dlg.addEventListener('close', () => {
      resolve(dlg.returnValue === 'ok');
      dlg.remove();
    });
    dlg.showModal();
    cancel.focus();
  });
}
