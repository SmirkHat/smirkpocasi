import { createDataset } from '../src/server/dataset';

const RAINVIEWER_URL = 'https://api.rainviewer.com/public/weather-maps.json';
const UPSTREAM_TIMEOUT_MS = 5000;

async function loadCatalog() {
  const response = await fetch(RAINVIEWER_URL, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`RainViewer responded with ${response.status}.`);
  const { host, generated, radar } = await response.json();
  if (!radar?.past?.length) throw new Error('RainViewer returned no radar frames.');
  return { host, generated, radar };
}

const catalog = createDataset({
  // A picture comes every 10 minutes. Keeping the list for ten more made the newest one up to twice as old.
  ttlMs: 2 * 60 * 1000,
  keepOnErrorMs: 30 * 60 * 1000,
  load: loadCatalog,
});

export default async function handler(req, res) {
  try {
    const frames = await catalog.current();
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    res.status(200).json(frames);
  } catch (error) {
    res.status(502).json({ error: 'RainViewer je dočasně nedostupný.', detail: error.message });
  }
}
