// IndexedDB storage. All player data lives only in this browser.
//   journeys   – {id, createdAt, status, source, settings, legChoices, scaleHistory, finishedAt?}
//   activities – minimal activity fields (keyPath id)
//   meta       – key/value (currentJourneyId, tokens, seen moments, sights log)
//   cache      – Wikipedia answers (not Strava data), {key, value, savedAt}
const DB_NAME = 'globe-runner';
const DB_VERSION = 2;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('journeys')) db.createObjectStore('journeys', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('activities')) db.createObjectStore('activities', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => (result = r));
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const getMeta = (key) => tx('meta', 'readonly', (s) => req2p(s.get(key)));
export const setMeta = (key, value) => tx('meta', 'readwrite', (s) => { s.put(value, key); });
export const deleteMeta = (key) => tx('meta', 'readwrite', (s) => { s.delete(key); });

export const getJourney = (id) => tx('journeys', 'readonly', (s) => req2p(s.get(id)));
export const getAllJourneys = () => tx('journeys', 'readonly', (s) => req2p(s.getAll()));
export const putJourney = (j) => tx('journeys', 'readwrite', (s) => { s.put(j); });

export const getAllActivities = () => tx('activities', 'readonly', (s) => req2p(s.getAll()));
export const putActivities = (list) => tx('activities', 'readwrite', (s) => { for (const a of list) s.put(a); });
export const deleteActivities = (ids) => tx('activities', 'readwrite', (s) => { for (const id of ids) s.delete(id); });
export const clearActivities = () => tx('activities', 'readwrite', (s) => { s.clear(); });

export const getCache = (key) => tx('cache', 'readonly', (s) => req2p(s.get(key)));
export const putCache = (key, value) => tx('cache', 'readwrite', (s) => { s.put({ key, value, savedAt: Date.now() }); });

export async function getCurrentJourney() {
  const id = await getMeta('currentJourneyId');
  return id ? getJourney(id) : null;
}

/** "Delete all my data": removes the whole database from this browser. */
export async function deleteEverything() {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
  await new Promise((resolve, reject) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = r.onblocked = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

/** Keep only the fields the game needs (Strava minimal-storage rule). */
export function minimalActivity(a) {
  return {
    id: a.id,
    sport_type: a.sport_type,
    start_date: a.start_date,
    start_date_local: a.start_date_local,
    distance: a.distance,
    moving_time: a.moving_time,
    total_elevation_gain: a.total_elevation_gain,
    ...(a.demo ? { demo: true } : {}),
  };
}
