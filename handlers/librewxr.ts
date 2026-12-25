import { createDataset } from '../src/server/dataset';

const LIBREWXR_URL = 'https://api.librewxr.net/public/weather-maps.json';
const UPSTREAM_TIMEOUT_MS = 5000;

async function loadCatalog() {
  const response = await fetch(LIBREWXR_URL, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`LibreWXR responded with ${response.status}.`);
  const { host, generated, radar } = await response.json();
  if (!radar?.past?.length) throw new Error('LibreWXR returned no radar frames.');
  return { host, generated, radar };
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
