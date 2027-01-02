import { createDataset } from '../src/server/dataset';

const LIBREWXR_URLS = [
  'https://api.librewxr.net/public/weather-maps.json',
  'https://api.pirateweather.net/librewxr/public/weather-maps.json',
];
const UPSTREAM_TIMEOUT_MS = 5000;

async function fetchCatalog(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`LibreWXR responded with ${response.status}.`);
  const { host, generated, radar } = await response.json();
  if (!radar?.past?.length) throw new Error('LibreWXR returned no radar frames.');
  return { host, generated, radar };
}

async function loadCatalog() {
  let lastError: unknown;
  for (const url of LIBREWXR_URLS) {
    try {
      return await fetchCatalog(url);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('LibreWXR is unavailable.');
}

export const libreWxrCatalog = createDataset({
  // New frames arrive every 10 minutes, so a minute of caching costs little freshness and spares the free public instance.
  ttlMs: 60 * 1000,
  // A longer outage should move the client to another radar instead of an ageing frame list.
  keepOnErrorMs: 30 * 60 * 1000,
  load: loadCatalog,
});

export default async function handler(req, res) {
  try {
    const catalog = await libreWxrCatalog.current();
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    res.status(200).json(catalog);
  } catch (error) {
    res.status(502).json({ error: 'LibreWXR je dočasně nedostupný.', detail: error.message });
  }
}
