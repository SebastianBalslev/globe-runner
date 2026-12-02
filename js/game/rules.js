// Sport rules table: which Strava sport_type counts on which kind of leg.
// To add a sport later, add it to SPORT_GROUPS (or create a new group) and
// give the group a row in RULES. A factor of 0 means "doesn't count".

export const SPORT_GROUPS = {
  run: ['Run', 'TrailRun', 'VirtualRun'],
  ride: ['Ride', 'GravelRide', 'MountainBikeRide', 'VirtualRide'],
  swim: ['Swim'],
};

/**
 * Per group, the factor applied on each leg mode:
 *  land  – overland legs
 *  ferry – sea legs while travelling by ferry (then × ferry factor)
 *  swim  – sea legs while swimming
 * `requires` names a journey setting that must be true for the group to count.
 */
export const RULES = {
  run: { land: 1, ferry: 1, swim: 0 },
  ride: { land: 1, ferry: 1, swim: 0, requires: 'countCycling' },
  swim: { land: 0, ferry: 0, swim: 1 },
};

/** Sport types that can be switched off individually in settings. */
export const TOGGLEABLE = {
  VirtualRun: 'includeVirtualRun',
  VirtualRide: 'includeVirtualRide',
};

const TYPE_TO_GROUP = Object.fromEntries(
  Object.entries(SPORT_GROUPS).flatMap(([g, types]) => types.map((t) => [t, g])),
);

export const sportGroup = (sportType) => TYPE_TO_GROUP[sportType] ?? null;

/**
 * Can this activity take part in the journey at all (ignoring leg type)?
 * Returns { group, reason } where reason is null if eligible.
 */
export function eligibility(sportType, settings) {
  const group = sportGroup(sportType);
  if (!group) return { group: null, reason: 'sport-not-counted' };
  const rule = RULES[group];
  if (rule.requires && !settings[rule.requires]) return { group, reason: 'cycling-off' };
  const toggle = TOGGLEABLE[sportType];
  if (toggle && settings[toggle] === false) return { group, reason: 'virtual-off' };
  return { group, reason: null };
}

/** Factor for a group on a leg mode ('land' | 'ferry' | 'swim'). */
export const ruleFactor = (group, legMode) => RULES[group]?.[legMode] ?? 0;

/** Total multiplier real km → map km for a group on a leg mode. */
export function multiplier(group, legMode, settings) {
  const f = ruleFactor(group, legMode);
  if (!f) return 0;
  const ferry = legMode === 'ferry' ? settings.ferryFactor ?? 1 : 1;
  return f * settings.scale * ferry;
}

/** Groups that count in a given leg mode under these settings. */
export const groupsCountingIn = (legMode, settings) =>
  Object.keys(RULES).filter(
    (g) => ruleFactor(g, legMode) > 0 && (!RULES[g].requires || settings[RULES[g].requires]),
  );
