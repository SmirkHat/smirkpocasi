import { createDataset } from '../src/server/dataset';

const METADATA_BASE = 'https://opendata.chmi.cz/meteorology/climate/now/metadata/';
const DATA_BASE = 'https://opendata.chmi.cz/meteorology/climate/now/data/';

const META_CACHE_TTL = 24 * 60 * 60 * 1000;
const META_RETRY_TTL = 10 * 60 * 1000;
const META_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const MISSING_FILE_TTL = 10 * 60 * 1000;
const MAX_MISSING_FILES = 2000;
const MAX_STATION_ATTEMPTS = 20;
const MAX_STATION_DISTANCE_KM = 80;
const MAX_MEASUREMENT_AGE_MS = 6 * 60 * 60 * 1000;
const MAX_GAUGE_LAG_MS = 10 * 60 * 1000;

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

async function loadMetadata(kind, day, signal) {
  const response = await fetch(`${METADATA_BASE}${kind}-${day}.json`, { signal });
  if (!response.ok) throw new Error(`Metadata fetch failed (${response.status})`);
  const values = (await response.json()).data?.data?.values || [];
  if (!values.length) throw new Error('Metadata are empty');
  return values;
}

/** WSI of every station that reports the element every ten minutes, or null when the list does not say. */
function stationsReporting(element, sensors) {
  const reporting = sensors.filter(([type, , code]) => type === '10M' && code === element).map(([, wsi]) => wsi);
  return reporting.length ? new Set(reporting) : null;
}

async function loadStationList(day, signal) {
  const [stations, sensors] = await Promise.all([
    loadMetadata('meta1', day, signal),
    loadMetadata('meta2', day, signal).catch(() => []),
  ]);
  const thermometers = stationsReporting('T', sensors);
  const gauges = stationsReporting('SRA10M', sensors);
  return {
    knowsSensors: Boolean(thermometers && gauges),
    stations: stations.map(([wsi, id, name, lon, lat, elevation]) => ({
      wsi, id, name, lon, lat, elevation,
      hasThermometer: thermometers?.has(wsi) ?? true,
      hasGauge: gauges?.has(wsi) ?? true,
    })),
  };
}

/** Today's list appears only after midnight UTC; until then yesterday's is the current one. */
export const chmiStations = createDataset<{ knowsSensors: boolean; stations: any[] }>({
  // Without the sensor list every station has to be tried, so that state is not kept for a day.
  ttlMs: ({ knowsSensors }) => (knowsSensors ? META_CACHE_TTL : META_RETRY_TTL),
  keepOnErrorMs: META_KEEP_MS,
  load: (_previous, signal) =>
    loadStationList(dayStamp(), signal).catch(() => loadStationList(dayStamp(1), signal)),
});

function dayStamp(offsetDays = 0) {
  return new Date(Date.now() - offsetDays * 86400000).toISOString().split('T')[0].replace(/-/g, '');
}

// Some listed stations publish no 10-minute file. Asking them one by one delayed the first one that does.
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

/** The first station in the given order with a fresh value of the element. */
async function firstMeasuring(stations, element, readStation) {
  for (const day of [dayStamp(), dayStamp(1)]) {
    for (const station of stations) {
      const values = await readStation(station, day);
      const latest = values && latestMeasurement(values);
      if (measurementIsFresh(latest) && hasValue(latest[element])) return { station, day, values, latest };
    }
  }
  return null;
}

/**
 * Rain from the closest gauge that is no further than the thermometer and has not fallen behind it.
 * A gauge that went silent hours ago would otherwise report its last shower as rain falling now.
 */
async function rainNear(gauges, thermometer, readStation) {
  const oldestAllowed = timestampMs(thermometer.latest.dt) - MAX_GAUGE_LAG_MS;
  for (const station of gauges) {
    if (station.dist > thermometer.station.dist) break;
    const values = await readStation(station, thermometer.day);
    const latest = values && latestMeasurement(values);
    if (latest && hasValue(latest.SRA10M) && timestampMs(latest.dt) >= oldestAllowed) return { station, latest };
  }
  return thermometer;
}

export default async function handler(req, res) {
  const { lat, lon } = req.query;

  if (!lat || !lon) {
    res.status(400).json({ error: 'Chybí lat nebo lon.' });
    return;
  }

  try {
    const { stations } = await chmiStations.current();

    const userLat = Number(lat);
    const userLon = Number(lon);

    const nearestStations = stations
      .map(s => ({ ...s, dist: distanceKm(userLat, userLon, s.lat, s.lon) }))
      .filter(s => s.dist <= MAX_STATION_DISTANCE_KM)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, MAX_STATION_ATTEMPTS);

    // Both searches usually end at the same station, whose file has over 100 KB.
    const files = new Map();
    const readStation = (station, day) => {
      const key = `${station.wsi}-${day}`;
      if (!files.has(key)) files.set(key, fetchStationData(station, day));
      return files.get(key);
    };
    const gauges = nearestStations.filter((station) => station.hasGauge);
    // Usually the one that is needed, so its download need not wait for the thermometer.
    if (gauges.length) readStation(gauges[0], dayStamp()).catch(() => undefined);

    // More than a third of the stations are bare rain gauges, and the closest one often is.
    const thermometer = await firstMeasuring(nearestStations.filter((station) => station.hasThermometer), 'T', readStation);
    if (!thermometer) throw new Error(`Nejsou dostupná čerstvá data pro stanice do ${MAX_STATION_DISTANCE_KM} km.`);
    const { station: nearest, values, latest } = thermometer;
    const rain = await rainNear(gauges, thermometer, readStation);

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
        precipitation: rain.latest.SRA10M,
        precipitationTime: rain.latest.dt,
        precipitationDistance: rain.station.dist,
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
