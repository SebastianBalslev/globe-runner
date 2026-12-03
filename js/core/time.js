// Time zone helpers (Intl only, no data files).

/** UTC offset in minutes of an IANA zone at a given instant. */
export function tzOffsetMinutes(tz, at = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at);
    const v = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
    const asUtc = Date.UTC(v.year, v.month - 1, v.day, v.hour % 24, v.minute);
    return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
  } catch {
    return null;
  }
}

/** Standard offset: the smaller of January and July (ignores daylight saving). */
export function standardOffsetMinutes(tz) {
  const jan = tzOffsetMinutes(tz, new Date(Date.UTC(2026, 0, 1)));
  const jul = tzOffsetMinutes(tz, new Date(Date.UTC(2026, 6, 1)));
  if (jan == null || jul == null) return null;
  return Math.min(jan, jul);
}

/** Local hour (0–23) in a zone. */
export function localHour(tz, at = new Date()) {
  const off = tzOffsetMinutes(tz, at);
  if (off == null) return null;
  return new Date(at.getTime() + off * 60000).getUTCHours();
}

/** Rough day/night: daytime between 06:00 and 18:59 local time. */
export const isDaytime = (tz, at = new Date()) => {
  const hr = localHour(tz, at);
  return hr == null ? true : hr >= 6 && hr < 19;
};
