/**
 * AccuWeather proxy.
 * Prefer ACCUWEATHER_KEY (official). Falls back to the public web client key
 * scraped from www.accuweather.com (HAR) — that key allows current + 24h hourly only.
 */
import { expiresAfter, sharedRun } from '../src/server/sharedRuns';

const BASE = 'https://api.accuweather.com';
const TIMEOUT_MS = 4500;
// Both lifetimes are the max-age AccuWeather itself sends with these answers.
const LOCATION_KEY_CACHE_MS = 24 * 60 * 60 * 1000;
const HOURLY_CACHE_MS = 20 * 60 * 1000;
const EMPTY_CACHE_MS = 60 * 1000;
const REFUSAL_CACHE_MS = 24 * 60 * 60 * 1000;
// Public key embedded by the AccuWeather website (radar / limited forecast). Override via env.
const DEFAULT_SITE_KEY = 'de13920f574d420984d3080b1fa6132b';

function coord(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(4) : null;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      Accept: 'application/json',
      'User-Agent': 'SmirkPocasi/2.0 (smirkhat.org)',
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const err: any = new Error(data?.Message || data?.message || `AccuWeather ${response.status}`);
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}

// Official keys often allow 120h; the website key is always refused, so it is asked for them once a day only.
let siteKeyRefusedAt = Number.NEGATIVE_INFINITY;

function refusedRecently() {
  const age = Date.now() - siteKeyRefusedAt;
  return age >= 0 && age < REFUSAL_CACHE_MS;
}

async function fetchHourly(locationKey, auth, isSiteKey) {
  const common = `${auth}&details=true&metric=true`;
  for (const hours of isSiteKey && refusedRecently() ? [24] : [120, 24]) {
    try {
      const hourly = await fetchJson(
        `${BASE}/forecasts/v1/hourly/${hours}hour/${locationKey}?${common}`
      );
      if (Array.isArray(hourly) && hourly.length) {
        return { hourly, hours };
      }
    } catch (error) {
      if (error.status === 403 || error.status === 401) {
        if (hours === 120 && isSiteKey) siteKeyRefusedAt = Date.now();
        continue;
      }
      throw error;
    }
  }
  return { hourly: [], hours: null };
}

/** Throws without a usable key, so a bad answer is forgotten in a minute and not kept for a day. */
async function findLocation(lat, lon, auth) {
  const location = await fetchJson(
    `${BASE}/locations/v1/cities/geoposition/search.json?${auth}&q=${encodeURIComponent(`${lat},${lon}`)}`
  );
  if (!location?.Key) throw new Error('AccuWeather location key not found.');
  return location;
}

export default async function handler(req, res) {
  const envKey = process.env.ACCUWEATHER_KEY || process.env.ACCU_KEY;
  const apiKey = envKey || process.env.ACCUWEATHER_SITE_KEY || DEFAULT_SITE_KEY;
  const unofficial = !envKey;

  const lat = coord(req.query.lat);
  const lon = coord(req.query.lon);

  if (!lat || !lon) {
    res.status(400).json({ error: 'Missing or invalid lat/lon.' });
    return;
  }

  const auth = new URLSearchParams({ apikey: apiKey });
  const cell = { lat: Number(lat), lon: Number(lon) };

  try {
    const location = await sharedRun(
      'accuweather-location', cell, () => findLocation(lat, lon, auth), expiresAfter(LOCATION_KEY_CACHE_MS),
    );
    const locationKey = location.Key;

    const common = `${auth}&details=true&metric=true`;
    const [current, hourlyResult]: any[] = await Promise.all([
      fetchJson(`${BASE}/currentconditions/v1/${locationKey}?${common}`),
      sharedRun(
        'accuweather-hourly', cell, () => fetchHourly(locationKey, auth, unofficial),
        ({ hourly }, startedAt) => startedAt + (hourly.length ? HOURLY_CACHE_MS : EMPTY_CACHE_MS),
      ),
    ]);

    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=1800');
    res.status(200).json({
      source: 'accuweather',
      unofficial,
      locationKey,
      locationName: location?.LocalizedName || location?.EnglishName || null,
      hourlyHours: hourlyResult.hours,
      current: Array.isArray(current) ? current[0] : current,
      hourly: hourlyResult.hourly,
    });
  } catch (error) {
    const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 502;
    res.status(status).json({
      error: 'AccuWeather is unavailable.',
      detail: error.message,
      upstream: error.data || null,
    });
  }
}
