// Wikipedia: page summaries (postcards) and geosearch (sights near you).
// Called straight from the player's browser; answers are cached in IndexedDB.
// Wikipedia content is CC BY-SA – every card links back to the article.
import * as db from '../storage/db.js';

const REST = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const API = 'https://en.wikipedia.org/w/api.php';
const MAX_AGE = 30 * 86400000;

async function cached(key, fetcher) {
  const hit = await db.getCache(key).catch(() => null);
  if (hit && Date.now() - hit.savedAt < MAX_AGE) return hit.value;
  try {
    const value = await fetcher();
    if (value) await db.putCache(key, value).catch(() => {});
    return value ?? hit?.value ?? null;
  } catch {
    return hit?.value ?? null; // offline: stale is better than nothing
  }
}

async function getJSON(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Summary of a page: {title, extract, image, url} or null. */
export function summary(title) {
  if (!title) return Promise.resolve(null);
  return cached(`summary:${title}`, async () => {
    const j = await getJSON(REST + encodeURIComponent(title.replace(/ /g, '_')));
    if (!j || j.type === 'disambiguation') return null;
    return {
      title: j.title,
      extract: j.extract ?? '',
      image: j.thumbnail?.source ?? null,
      url: j.content_urls?.mobile?.page ?? j.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
    };
  });
}

/** Articles within 10 km of a point: [{pageid, title, lat, lng, distM}] (max 10). */
export function geosearch(lat, lng) {
  const key = `geo:${lat.toFixed(2)},${lng.toFixed(2)}`;
  return cached(key, async () => {
    const q = new URLSearchParams({ action: 'query', list: 'geosearch', gscoord: `${lat}|${lng}`, gsradius: '10000', gslimit: '10', format: 'json', origin: '*' });
    const j = await getJSON(`${API}?${q}`);
    if (!j?.query?.geosearch) return null;
    return j.query.geosearch.map((g) => ({ pageid: g.pageid, title: g.title, lat: g.lat, lng: g.lon, distM: g.dist }));
  }).then((v) => v ?? []);
}

/** Pick 1–3 interesting sights: skip lists, stations and plain administrative pages. */
export function pickSights(results, max = 3) {
  const boring = /^(List of|Lists of)|railway station|metro station|bus station|\(constituency\)|District$|Municipality|Province$|Airport$/i;
  return results.filter((r) => !boring.test(r.title)).slice(0, max);
}
