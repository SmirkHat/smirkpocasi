import { sharedRun } from '../src/server/sharedRuns';

const YR_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';

function coordinate(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(4) : value;
}

function normalizedAltitude(value) {
  const number = Number(value);
  return Number.isFinite(number) ? String(Math.round(number)) : null;
}

const TIMEOUT_MS = 4500;
const HOUR_MS = 60 * 60 * 1000;

async function requestForecast(params: URLSearchParams) {
  const response = await fetch(`${YR_URL}?${params}`, {
    headers: { 'User-Agent': 'SmirkPocasi/2.0 smirkhat.org' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = { ...(await response.json()), fetchedAt: new Date().toISOString() };
  return { ok: response.ok, status: response.status, headers: response.headers, data };
}

/**
 * MET Norway's terms ask clients not to repeat a request before its Expires time, about half an hour.
 * The first step of the forecast is the current hour, so the copy must not outlive that hour either.
 */
function untilExpires({ ok, headers }: Awaited<ReturnType<typeof requestForecast>>, startedAt: number) {
  const expires = Date.parse(headers.get('Expires') ?? '');
  if (!ok || !Number.isFinite(expires)) return startedAt;
  return Math.min(expires, (Math.floor(startedAt / HOUR_MS) + 1) * HOUR_MS);
}

export default async function handler(req, res) {
  const { lat, lon, altitude } = req.query;

  if (!lat || !lon) {
    res.status(400).json({ error: 'Missing lat or lon.' });
    return;
  }

  const params = new URLSearchParams({
    lat: coordinate(lat),
    lon: coordinate(lon)
  });

  const altitudeValue = normalizedAltitude(altitude);
  if (altitudeValue !== null) params.set('altitude', altitudeValue);

  try {
    const cell = { lat: Number(lat), lon: Number(lon) };
    const response = await sharedRun(`yr-forecast${altitudeValue ?? ''}`, cell, () => requestForecast(params), untilExpires);
    const { data } = response;

    if (!response.ok) {
      res.status(response.status).json(data);
      return;
    }

    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=1800');
    if (response.headers.get('Last-Modified')) res.setHeader('Last-Modified', response.headers.get('Last-Modified'));
    res.status(200).json(data);
  } catch (error) {
    res.status(502).json({ error: 'MET Norway Locationforecast is unavailable.', detail: error.message });
  }
}
