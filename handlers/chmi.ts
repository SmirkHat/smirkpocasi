import { createDataset } from '../src/server/dataset';

const METADATA_BASE = 'https://opendata.chmi.cz/meteorology/climate/now/metadata/';
const DATA_BASE = 'https://opendata.chmi.cz/meteorology/climate/now/data/';

const META_CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours
const MISSING_FILE_TTL = 10 * 60 * 1000;
const MAX_MISSING_FILES = 2000;
const MAX_STATION_ATTEMPTS = 20;
const MAX_STATION_DISTANCE_KM = 80;
const MAX_MEASUREMENT_AGE_MS = 6 * 60 * 60 * 1000;

function timestampMs(value) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function latestMeasurement(values) {
  const measurements = measurementsFromValues(values);
  const latestTime = Object.keys(measurements).sort().reverse()[0];
  return latestTime ? measurements[latestTime] : null;
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== '';
}

function measurementIsFresh(measurement) {
  const ms = timestampMs(measurement?.dt);
  return ms !== null && Math.abs(Date.now() - ms) <= MAX_MEASUREMENT_AGE_MS;
}

function measurementsFromValues(values) {
  const measurements = {};
  values.forEach(v => {
    const [, element, dt, val] = v;
    if (!measurements[dt]) measurements[dt] = { dt };
    measurements[dt][element] = val;
  });
  return measurements;
}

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

async function loadStationList(day) {
  const response = await fetch(`${METADATA_BASE}meta1-${day}.json`);
  if (!response.ok) throw new Error(`Metadata fetch failed (${response.status})`);
  const values = (await response.json()).data?.data?.values || [];
  if (!values.length) throw new Error('Metadata are empty');
  return values.map(([wsi, id, name, lon, lat, elevation]) => ({ wsi, id, name, lon, lat, elevation }));
}

/** Today's list appears only after midnight UTC; until then yesterday's is the current one. */
export const chmiStations = createDataset({
  ttlMs: META_CACHE_TTL,
  load: () => loadStationList(dayStamp()).catch(() => loadStationList(dayStamp(1))),
});

function dayStamp(offsetDays = 0) {
  return new Date(Date.now() - offsetDays * 86400000).toISOString().split('T')[0].replace(/-/g, '');
}

// Many stations on the list publish no 10-minute file. Asking them one by one delayed the first one that does.
const missingFiles = new Map<string, number>();

function rememberMissing(file) {
  if (missingFiles.size >= MAX_MISSING_FILES) missingFiles.clear();
  missingFiles.set(file, Date.now() + MISSING_FILE_TTL);
}

async function fetchStationData(station, day) {
  const file = `10m-${station.wsi}-${day}.json`;
  if (Date.now() < (missingFiles.get(file) ?? 0)) return null;
  const response = await fetch(`${DATA_BASE}${file}`);
  if (response.status === 404) rememberMissing(file);
  if (!response.ok) return null;

  const json = await response.json();
  const values = json.data?.data?.values || [];
  if (!values.length) return null;

  return values;
}

export default async function handler(req, res) {
  const { lat, lon } = req.query;

  if (!lat || !lon) {
    res.status(400).json({ error: 'Chybí lat nebo lon.' });
    return;
  }

  try {
    const stations = await chmiStations.current();

    const userLat = Number(lat);
    const userLon = Number(lon);

    const nearestStations = stations
      .map(s => ({ ...s, dist: distanceKm(userLat, userLon, s.lat, s.lon) }))
      .filter(s => s.dist <= MAX_STATION_DISTANCE_KM)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, MAX_STATION_ATTEMPTS);

    let nearest = null;
    let values = [];
    let latest = null;
    let nearestGauge = null;

    for (const day of [dayStamp(), dayStamp(1)]) {
      for (const station of nearestStations) {
        const stationValues = await fetchStationData(station, day);
        if (!stationValues) continue;
        const candidate = latestMeasurement(stationValues);
        if (!measurementIsFresh(candidate)) continue;
        if (!nearestGauge && hasValue(candidate.SRA10M)) nearestGauge = candidate;
        // More than a third of the stations are bare rain gauges, and the closest one often is.
        if (!hasValue(candidate.T)) continue;

        nearest = station;
        values = stationValues;
        latest = candidate;
        break;
      }
      if (nearest) break;
    }

    if (!nearest || !latest) throw new Error(`Nejsou dostupná čerstvá data pro stanice do ${MAX_STATION_DISTANCE_KM} km.`);

    const measurements = measurementsFromValues(values);
    const sortedTimes = Object.keys(measurements).sort().reverse();

    const result = {
      station: {
        id: nearest.id,
        wsi: nearest.wsi,
        name: nearest.name,
        distance: nearest.dist,
        elevation: nearest.elevation
      },
      current: {
        time: latest.dt,
        temperature: latest.T,
        humidity: latest.H,
        pressure: latest.P,
        windSpeed: latest.F,
        windDirection: latest.D,
        precipitation: nearestGauge?.SRA10M ?? latest.SRA10M,
        windGust: latest.Fmax
      },
      history: sortedTimes.slice(0, 12).map(t => ({
        time: t,
        temperature: measurements[t].T,
        precipitation: measurements[t].SRA10M
      })),
      attribution: 'Data: ČHMÚ (OpenData)'
    };

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json(result);
  } catch (error) {
    res.status(502).json({ error: 'ČHMÚ data jsou nedostupná.', detail: error.message });
  }
}
