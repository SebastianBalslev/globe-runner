// Which "moments" (postcards, welcomes, stamps, milestones) to show for events
// the player has not seen yet. Pure, so it can be tested.

export const eventKey = (e) => `${e.type}:${e.stopId ?? e.crossing ?? e.toward ?? ''}:${Math.round(e.km ?? 0)}`;

const SHOWN = new Set(['arrive', 'border', 'crossed', 'sea-halfway', 'dateline', 'equator', 'journey-halfway', 'finish']);
const MAX = 6;

/**
 * @param {Array} events   state.events
 * @param {Set<string>} seen  keys already shown
 * @returns {Array} moments [{kind, event, ...}]
 */
export function selectMoments(events, seen) {
  const fresh = events.filter((e) => SHOWN.has(e.type) && !seen.has(eventKey(e)));
  if (!fresh.length) return [];
  const arrivals = fresh.filter((e) => e.type === 'arrive');
  if (arrivals.length > 3) {
    // a big jump (first import, long holiday): one summary + the latest postcard
    const out = [{ kind: 'summary', cities: arrivals.length, countries: fresh.filter((e) => e.type === 'border' && e.first).length, seas: fresh.filter((e) => e.type === 'crossed').length }];
    for (const e of fresh) if (['dateline', 'equator', 'journey-halfway'].includes(e.type)) out.push({ kind: e.type, event: e });
    const fin = fresh.find((e) => e.type === 'finish');
    out.push(fin ? { kind: 'finish', event: fin } : { kind: 'postcard', event: arrivals[arrivals.length - 1] });
    return out.length > MAX ? [...out.slice(0, MAX - 1), out[out.length - 1]] : out;
  }
  const out = [];
  for (const e of fresh) {
    if (e.type === 'arrive') out.push({ kind: 'postcard', event: e });
    else if (e.type === 'border') out.push({ kind: 'welcome', event: e });
    else out.push({ kind: e.type, event: e });
  }
  // keep postcards and the finish; drop the oldest small moments if there are too many
  while (out.length > MAX) {
    const i = out.findIndex((m) => m.kind !== 'postcard' && m.kind !== 'finish');
    out.splice(i < 0 ? 0 : i, 1);
  }
  return out;
}

/**
 * Text for the after-sync line: "You ran 8.2 km and rode 40 km → 482 km closer to Istanbul".
 * @returns {{parts: Array<{group, km}>, gainedKm: number, target: object|null, arrived: boolean}}
 */
export function syncSummary(before, after, newIds) {
  const ids = new Set(newIds.map(String));
  const parts = { run: 0, ride: 0, swim: 0 };
  for (const a of after.activities) if (ids.has(String(a.id)) && a.group) parts[a.group] += a.realKm;
  const target = before.nextCity?.stop ?? before.nextStop ?? null;
  const arrived = !!target && after.visited.length > before.visited.length && after.visited.includes(target.id);
  return {
    parts: Object.entries(parts).filter(([, km]) => km > 0).map(([group, km]) => ({ group, km })),
    gainedKm: after.traveledKm - before.traveledKm,
    target,
    arrived,
  };
}
