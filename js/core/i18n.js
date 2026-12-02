// Minimal i18n: t('panel.toGo', { km: '12 km' }). Strings live in /i18n/<lang>.json.
let strings = {};

export async function loadLanguage(lang = 'en') {
  const res = await fetch(new URL(`../../i18n/${lang}.json`, import.meta.url));
  strings = await res.json();
  document.documentElement.lang = lang;
}

export function setStrings(s) { strings = s; }

export function t(key, vars = {}) {
  const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), strings);
  if (typeof v !== 'string') return key;
  return v.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
}

/** Fill [data-i18n] and [data-i18n-aria] attributes in a DOM subtree. */
export function translateDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const label = t(el.dataset.i18nAria);
    el.setAttribute('aria-label', label);
    el.title = label;
  });
}
