import { createDataset } from '../src/server/dataset';

const META_URL = 'https://opendata.chmi.cz/air_quality/now/metadata/metadata.json';
const DATA_URL = 'https://opendata.chmi.cz/air_quality/now/data/airquality_1h_avg_CZ.csv';

const META_TTL = 24 * 60 * 60 * 1000;
const DATA_TTL = 10 * 60 * 1000;
const STATION_LIST_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
/** The hour in the file begins 1.5 to 2.5 hours before now. */
const MAX_MEASUREMENT_AGE_MS = 4 * 60 * 60 * 1000;
const NEAREST_LIMIT = 10;
const CANDIDATE_SCAN = 50;
const MAX_STATION_KM = 80;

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

// The feed carries the class ID from ČHMÚ's AirQualityIndex.csv, not the index itself (0 = incomplete data).
// `aqi` is our rough position of the class on the European scale.
const AIR_QUALITY_CLASSES = {
  1: { label: 'Velmi dobrá až dobrá', level: '1A', aqi: 15 },
  2: { label: 'Velmi dobrá až dobrá', level: '1B', aqi: 30 },
  3: { label: 'Přijatelná', level: '2A', aqi: 45 },
  4: { label: 'Přijatelná', level: '2B', aqi: 55 },
  5: { label: 'Zhoršená až špatná', level: '3A', aqi: 75 },
  6: { label: 'Zhoršená až špatná', level: '3B', aqi: 90 }
};

export function airQualityClass(id) {
  return AIR_QUALITY_CLASSES[id] ?? { label: 'Neúplná data', level: null, aqi: null };
}

let stationsValidator: { etag: string | null; lastModified: string | null } = { etag: null, lastModified: null };
let measurementsValidator: { etag: string | null; lastModified: string | null } = { etag: null, lastModified: null };

function validatorHeaders(previous, validator) {
  const headers: Record<string, string> = {};
  if (!previous) return headers;
  if (validator.etag) headers['If-None-Match'] = validator.etag;
  if (validator.lastModified) headers['If-Modified-Since'] = validator.lastModified;
  return headers;
}

async function loadStations(previous, signal) {
  const response = await fetch(META_URL, { headers: validatorHeaders(previous, stationsValidator), signal });
  if (previous && response.status === 304) return previous;
  if (!response.ok) throw new Error('AQI metadata fetch failed');
  const json = await response.json();
  const localities = json.data?.Localities || [];
  const stations = [];

  for (const locality of localities) {
    if (locality.Active === false) continue;
    const lat = locality.Localization?.LatAsNumber;
    const lon = locality.Localization?.LonAsNumber;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    const components = new Map();
    for (const program of locality.MeasuringPrograms || []) {
      for (const measurement of program.Measurements || []) {
        if (!measurement.IdRegistration || !measurement.ComponentCode) continue;
        components.set(String(measurement.IdRegistration), measurement.ComponentCode);
      }
    }

    stations.push({
      code: locality.LocalityCode,
      name: locality.Name || locality.BasicInfo?.LocalityName || locality.LocalityCode,
      lat,
      lon,
      components
    });
  }

  if (!stations.length) throw new Error('AQI metadata are empty');
  stationsValidator = { etag: response.headers.get('ETag'), lastModified: response.headers.get('Last-Modified') };
  return stations;
}

async function loadMeasurements(previous, signal) {
  const response = await fetch(DATA_URL, { cache: 'no-store', headers: validatorHeaders(previous, measurementsValidator), signal });
  if (previous && response.status === 304) return previous;
  if (!response.ok) throw new Error('AQI data fetch failed');
  const text = await response.text();
  const rows = new Map();

  for (const line of text.split(/\r?\n/).slice(1)) {
    if (!line.trim()) continue;
    const [idRegistration, startTime, idValueType, value] = line.split(',').map((part) => part.trim());
    const type = Number(idValueType);
    if (type !== 8 && type !== 148) continue;
    const numeric = Number(value);
    if (!value || !Number.isFinite(numeric) || !(Date.now() - Date.parse(startTime) <= MAX_MEASUREMENT_AGE_MS)) continue;

    if (!rows.has(idRegistration)) rows.set(idRegistration, { updatedAt: startTime });
    const entry = rows.get(idRegistration);
    entry.updatedAt = startTime;
    if (type === 148) entry.index = numeric;
    else entry.value = numeric;
  }

  if (!rows.size) throw new Error('AQI data are empty or out of date');
  measurementsValidator = { etag: response.headers.get('ETag'), lastModified: response.headers.get('Last-Modified') };
  return rows;
}

export const aqiStations = createDataset({ ttlMs: META_TTL, keepOnErrorMs: STATION_LIST_KEEP_MS, load: loadStations });
export const aqiMeasurements = createDataset({ ttlMs: DATA_TTL, load: loadMeasurements });

function stationReading(station, measurements) {
  const values: Record<string, number> = {};
  let updatedAt = null;
  let indexValue = null;

  for (const [idRegistration, component] of station.components.entries()) {
    const row = measurements.get(String(idRegistration));
    if (!row || Date.now() - Date.parse(row.updatedAt) > MAX_MEASUREMENT_AGE_MS) continue;
    updatedAt = row.updatedAt || updatedAt;
    if (component === 'INDX' && row.index != null) indexValue = row.index;
    if (row.value == null) continue;
    if (component === 'PM10') values.pm10 = row.value;
    if (component === 'PM2_5' || component === 'PM25') values.pm25 = row.value;
    if (component === 'NO2') values.no2 = row.value;
    if (component === 'O3') values.o3 = row.value;
    if (component === 'SO2') values.so2 = row.value;
    if (component === 'INDX') indexValue = row.value;
  }

  const index = airQualityClass(indexValue);
  if (!Object.keys(values).length && index.level == null) return null;
  return {
    station: {
      code: station.code,
      name: station.name,
      lat: station.lat,
      lon: station.lon,
      distanceKm: station.distanceKm == null ? undefined : Number(station.distanceKm.toFixed(1))
    },
    aqi: index.aqi,
    indexValue,
    indexLevel: index.level,
    label: index.label,
    pm10: values.pm10 ?? null,
    pm25: values.pm25 ?? null,
    no2: values.no2 ?? null,
    o3: values.o3 ?? null,
    so2: values.so2 ?? null,
    updatedAt
  };
}

export async function airQualityMap() {
  const [stations, measurements] = await Promise.all([aqiStations.current(), aqiMeasurements.current()]);
  return stations.flatMap((station) => {
    const reading = stationReading(station, measurements);
    if (!reading) return [];
    const { indexLevel, label, pm10, pm25, no2, o3, so2, updatedAt } = reading;
    return [{ code: station.code, name: station.name, lat: station.lat, lon: station.lon,
      indexLevel, label, pm10, pm25, no2, o3, so2, updatedAt }];
  }).sort((a, b) => a.name.localeCompare(b.name, 'cs'));
}

/** The closest stations that measure anything, or null when none is within reach. */
function airQualityAt(stations, measurements, lat, lon) {
  const ranked = stations
    .map((station) => ({ ...station, distanceKm: distanceKm(lat, lon, station.lat, station.lon) }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const nearest = [];
  for (const station of ranked.slice(0, CANDIDATE_SCAN)) {
    if (station.distanceKm > MAX_STATION_KM) break;
    const reading = stationReading(station, measurements);
    if (!reading || (reading.pm10 == null && reading.pm25 == null && reading.no2 == null && reading.indexValue == null)) continue;
    nearest.push(reading);
    if (nearest.length >= NEAREST_LIMIT) break;
  }
  if (!nearest.length) return null;
  return { ...nearest[0], stations: nearest, attribution: 'Data: ČHMÚ OpenData (kvalita ovzduší / ISKO)' };
}

/** The same from the files in memory. Nobody waits for a download here. */
export function airQualityAtHand(lat: number, lon: number) {
  const stations = aqiStations.atHand();
  const measurements = aqiMeasurements.atHand();
  return stations && measurements && airQualityAt(stations, measurements, lat, lon);
}

export default async function handler(req, res) {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    res.status(400).json({ error: 'Chybí lat nebo lon.' });
    return;
  }

  try {
    const [stations, measurements] = await Promise.all([aqiStations.current(), aqiMeasurements.current()]);
    const answer = airQualityAt(stations, measurements, lat, lon);
    if (!answer) {
      res.status(404).json({ error: 'Pro tuto polohu nejsou dostupná imisní data ČHMÚ.' });
      return;
    }

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json(answer);
  } catch (error) {
    res.status(502).json({ error: 'ČHMÚ AQI je nedostupné.', detail: error.message });
  }
}
