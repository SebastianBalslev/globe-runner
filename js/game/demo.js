// "Try with demo data": six months of realistic, fictional activities in the
// same shape as the Strava API returns them. Deterministic for a given seed.

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n) => String(n).padStart(2, '0');
const isoLocal = (d) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00Z`;

// Rough Central European offset (summer time Apr–Oct)
const offsetHours = (d) => (d.getUTCMonth() >= 3 && d.getUTCMonth() <= 9 ? 2 : 1);

function partOfDay(h) {
  if (h < 11) return 'Morning';
  if (h < 14) return 'Lunch';
  if (h < 18) return 'Afternoon';
  if (h < 21) return 'Evening';
  return 'Night';
}

const NAMES = {
  Run: 'Run', TrailRun: 'Trail Run', VirtualRun: 'Treadmill Run',
  Ride: 'Ride', GravelRide: 'Gravel Ride', VirtualRide: 'Indoor Ride',
  Swim: 'Swim', Walk: 'Walk', Hike: 'Hike',
};

/**
 * @param {{endDate?: string|Date, months?: number, seed?: number}} opts
 * @returns {Array} Strava-shaped activities, oldest first
 */
export function generateDemoActivities({ endDate = new Date(), months = 6, seed = 42 } = {}) {
  const rnd = mulberry32(seed);
  const r = (min, max) => min + rnd() * (max - min);
  const chance = (p) => rnd() < p;

  const end = new Date(endDate);
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setUTCMonth(start.getUTCMonth() - months);

  const totalDays = Math.round((end - start) / 86400000);
  const sickFrom = Math.floor(totalDays * 0.45); // one week off, as in real life
  const out = [];
  let id = 9100000000;

  const add = (day, sport, km, { hour, paceMinPerKm, speedKmh, swimPer100, elevPerKm = 5 }) => {
    const local = new Date(start.getTime() + day * 86400000);
    const h = hour ?? (chance(0.3) ? r(5.6, 6.9) : r(17, 21.5));
    local.setUTCHours(Math.floor(h), Math.floor((h % 1) * 60), 0, 0);
    const utc = new Date(local.getTime() - offsetHours(local) * 3600000);
    let moving;
    if (swimPer100) moving = (km * 10) * swimPer100 * 60;
    else if (speedKmh) moving = (km / speedKmh) * 3600;
    else moving = km * paceMinPerKm * 60;
    const indoor = sport.startsWith('Virtual') || sport === 'Swim';
    out.push({
      id: id++,
      name: sport === 'VirtualRun' || sport === 'VirtualRide' ? NAMES[sport] : `${partOfDay(local.getUTCHours())} ${NAMES[sport]}`,
      sport_type: sport,
      start_date: isoLocal(utc),
      start_date_local: isoLocal(local),
      distance: Math.round(km * 1000),
      moving_time: Math.round(moving),
      total_elevation_gain: indoor ? 0 : Math.round(km * elevPerKm * r(0.5, 1.6)),
      demo: true,
    });
  };

  for (let day = 0; day < totalDays; day++) {
    if (day >= sickFrom && day < sickFrom + 7) continue;
    const date = new Date(start.getTime() + day * 86400000);
    const dow = date.getUTCDay(); // 0 = Sunday
    const progress = day / totalDays; // gets a little fitter over time
    const winter = date.getUTCMonth() <= 1 || date.getUTCMonth() >= 10;

    // Running: Tue, Thu easy; Sat long; sometimes Mon
    if ((dow === 2 || dow === 4) && chance(0.85)) {
      const sport = winter && chance(0.25) ? 'VirtualRun' : 'Run';
      add(day, sport, r(6, 10 + progress * 3), { paceMinPerKm: r(5.1, 5.9) });
    }
    if (dow === 6 && chance(0.9)) {
      const long = r(14, 18 + progress * 8);
      const trail = chance(0.2);
      add(day, trail ? 'TrailRun' : 'Run', long, { hour: r(7.5, 10), paceMinPerKm: r(5.4, 6.3), elevPerKm: trail ? 25 : 6 });
    }
    if (dow === 1 && chance(0.35)) add(day, 'Run', r(4.5, 7), { paceMinPerKm: r(5.3, 6) });

    // Cycling: Wed indoor/outdoor, Sun long ride
    if (dow === 3 && chance(0.7)) {
      if (winter) add(day, 'VirtualRide', r(25, 40), { speedKmh: r(28, 32) });
      else add(day, 'Ride', r(30, 50), { speedKmh: r(26, 30), elevPerKm: 6 });
    }
    if (dow === 0 && chance(0.75)) {
      const gravel = chance(0.2);
      add(day, gravel ? 'GravelRide' : 'Ride', r(50, 90 + progress * 40), { hour: r(8, 11), speedKmh: r(24, 29), elevPerKm: gravel ? 9 : 7 });
    }

    // Swimming: Mon/Fri pool
    if ((dow === 1 || dow === 5) && chance(0.55)) add(day, 'Swim', r(1.5, 3.2), { swimPer100: r(1.8, 2.2), hour: r(6, 7.5) });

    // Things that never count (shown greyed out in the log)
    if (dow === 0 && chance(0.25)) add(day, 'Walk', r(3, 7), { paceMinPerKm: r(10, 12), hour: r(13, 16) });
    if (dow === 6 && chance(0.08)) add(day, 'Hike', r(8, 15), { paceMinPerKm: r(12, 15), hour: r(9, 11), elevPerKm: 40 });
  }

  // A half marathon race near the end
  add(totalDays - 20, 'Run', 21.0975, { hour: 9.5, paceMinPerKm: 4.95 });
  return out.sort((a, b) => a.start_date.localeCompare(b.start_date));
}
