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
