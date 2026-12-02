// Formatting in English: "2 Dec 2026", "6,050 km".
const KM_PER_MILE = 1.609344;
const nf = (digits) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

export function formatDistance(km, units = 'km', { digits } = {}) {
  const v = units === 'mi' ? km / KM_PER_MILE : km;
  const d = digits ?? (v < 10 ? 1 : 0);
  return `${nf(d).format(v)} ${units === 'mi' ? 'mi' : 'km'}`;
}

export const formatPercent = (f) => `${nf(f < 0.1 ? 1 : 0).format(f * 100)}%`;

export function formatDate(d) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(d));
}

/** Local time at an IANA time zone, e.g. "14:05". */
export function localTime(tz, at = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(at);
}

/** Regional-indicator flag emoji from an ISO 3166-1 alpha-2 code. */
export function flag(iso) {
  if (!iso || iso.length !== 2) return '';
  return String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
