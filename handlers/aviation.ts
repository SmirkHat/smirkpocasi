import { createDataset } from '../src/server/dataset';

const AIRPORTS = [
  { id: 'LKPR', name: 'Praha Ruzyně', lat: 50.1008, lon: 14.2600 },
  { id: 'LKTB', name: 'Brno Tuřany', lat: 49.1514, lon: 16.6939 },
  { id: 'LKMT', name: 'Ostrava Mošnov', lat: 49.6961, lon: 18.1111 },
  { id: 'LKKU', name: 'Kunovice', lat: 49.0294, lon: 17.4397 },
  { id: 'LKKV', name: 'Karlovy Vary', lat: 50.2031, lon: 12.9150 },
  { id: 'LKPD', name: 'Pardubice', lat: 50.0150, lon: 15.7397 }
];

function distanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

type Reports = Map<string, any>;

/** All airports at once: the API needs seconds even for one, and the answer then serves every place. */
async function loadReports(kind: 'metar' | 'taf', signal: AbortSignal) {
  const ids = AIRPORTS.map((airport) => airport.id).join(',');
  const response = await fetch(`https://aviationweather.gov/api/data/${kind}?ids=${ids}&format=json`, { signal });
  if (!response.ok) throw new Error(`Aviation Weather ${kind} ${response.status}`);
  const reports: any[] = await response.json();
  if (!Array.isArray(reports) || !reports.length) throw new Error(`Aviation Weather ${kind} is empty`);
  const issuedAt = (report) => Date.parse(report.reportTime ?? report.issueTime) || 0;
  // A corrected report comes next to the one it replaces.
  return new Map(reports.sort((a, b) => issuedAt(a) - issuedAt(b)).map((report) => [report.icaoId, report]));
}

// Every report carries its own time and loses weight with age, so an older copy is honest while the API is slow.
export const metarReports = createDataset<Reports>({
  ttlMs: 5 * 60 * 1000,
  keepOnErrorMs: 60 * 60 * 1000,
  load: (_previous, signal) => loadReports('metar', signal),
});
export const tafReports = createDataset<Reports>({
  ttlMs: 60 * 60 * 1000,
  keepOnErrorMs: 6 * 60 * 60 * 1000,
  load: (_previous, signal) => loadReports('taf', signal),
});

function nearestAirport(lat: number, lon: number) {
  return AIRPORTS
    .map(a => ({ ...a, dist: distanceKm(lat, lon, a.lat, a.lon) }))
    .sort((a, b) => a.dist - b.dist)[0];
}

function reportsOf(airport: ReturnType<typeof nearestAirport>, metars: Reports, tafs: Reports | null) {
  return {
    airport,
    fetchedAt: metarReports.loadedAt(),
    metar: metars.get(airport.id) || null,
    taf: tafs?.get(airport.id) || null,
    attribution: 'Data: NOAA Aviation Weather'
  };
}

/** The reports in memory for the closest airport, or null. Nobody waits for a download here. */
export function reportsAtHand(lat: number, lon: number) {
  const metars = metarReports.atHand();
  return metars && reportsOf(nearestAirport(lat, lon), metars, tafReports.atHand());
}

export default async function handler(req, res) {
  const { lat, lon } = req.query;

  if (!lat || !lon) {
    res.status(400).json({ error: 'Chybí lat nebo lon.' });
    return;
  }

  try {
    // The TAF is only a note next to the measurement, so it comes along if it is ready by then.
    let tafs: Reports | null = null;
    void tafReports.current().then((reports) => { tafs = reports; }, () => undefined);
    const metars = await metarReports.current();

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json(reportsOf(nearestAirport(Number(lat), Number(lon)), metars, tafs));
  } catch (error) {
    res.status(502).json({ error: 'Letecká data jsou nedostupná.', detail: error.message });
  }
}
