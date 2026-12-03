// Scale presets chosen by the player. Map km = real km × multiplier
// (× ferry factor on ferry legs).

export const SCALES = [
  { id: 'legend', multiplier: 1 },
  { id: 'ultra', multiplier: 2 },
  { id: 'marathoner', multiplier: 5 },
  { id: 'explorer', multiplier: 10 },
  { id: 'traveller', multiplier: 25 },
  { id: 'sprinter', multiplier: 50 },
  { id: 'tourist', multiplier: 100 },
];

export const DEFAULT_SCALE_ID = 'explorer';
export const DEFAULT_FERRY_FACTOR = 3;

export const scaleById = (id) => SCALES.find((s) => s.id === id) ?? null;
export const scaleByMultiplier = (m) => SCALES.find((s) => s.multiplier === m) ?? null;

/** Legend is true 1:1 by default, so the ferry factor is off (×1). */
export const defaultFerryFactor = (scaleId) => (scaleId === 'legend' ? 1 : DEFAULT_FERRY_FACTOR);

/**
 * Change the scale of a journey (pure). The whole journey is recomputed from
 * all activities with the new scale; the change is noted in scaleHistory.
 */
export function changeScale(journey, newId, now = new Date()) {
  const s = journey.settings;
  const to = scaleById(newId);
  if (!to || to.id === s.scaleId) return journey;
  const ferryFactor = s.ferryFactor === defaultFerryFactor(s.scaleId) ? defaultFerryFactor(to.id) : s.ferryFactor;
  return {
    ...journey,
    settings: { ...s, scaleId: to.id, scale: to.multiplier, ferryFactor },
    scaleHistory: [...(journey.scaleHistory ?? []), { fromId: s.scaleId, toId: to.id, at: now.toISOString() }],
  };
}
