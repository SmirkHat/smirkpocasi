import { calculateDewPoint } from '../utils/weatherMath';

const MAX_AGE_MS = 2 * 60 * 60 * 1000;
const SEARCH_RADIUS_KM = 25;
const MAX_STATIONS = 8;

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const earthRadiusKm = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function sensorValue(row: any, key: string): number | null {
  const entry = row?.sensordatavalues?.find((item: any) => item.value_type === key);
  if (!entry || entry.value == null || entry.value === '') return null;
  const value = Number(entry.value);
  return Number.isFinite(value) ? value : null;
}

function rowTimestamp(row: any): number {
  const raw = row?.timestamp;
  if (!raw) return 0;
  const iso = String(raw).includes('T') ? String(raw) : `${String(raw).replace(' ', 'T')}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function average(values: Array<number | null>): number | null {
  const usable = values.filter((value): value is number => value !== null && Number.isFinite(value));
  return usable.length ? usable.reduce((sum, value) => sum + value, 0) / usable.length : null;
}

/**
 * Keyless community observations from Sensor.Community (ODC-DbCL 1.0).
 * Filters to recent outdoor temperature readings inside 25 km, deduplicated per sensor ID.
 */
export async function fetchSensorCommunity(location: { lat: number; lon: number }, { signal }: { signal?: AbortSignal } = {}) {
  const url = `https://data.sensor.community/airrohr/v1/filter/area=${location.lat.toFixed(3)},${location.lon.toFixed(3)},${SEARCH_RADIUS_KM}`;
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Sensor.Community responded with ${response.status}.`);

  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Sensor.Community returned invalid payload.');

  const now = Date.now();
  const bySensor = new Map<string, any>();

  for (const row of rows) {
    if (Number(row?.location?.indoor) === 1) continue;
    const temp = sensorValue(row, 'temperature');
    if (temp === null || temp < -50 || temp > 60) continue;
    const ts = rowTimestamp(row);
    if (!ts || now - ts > MAX_AGE_MS || ts - now > 5 * 60 * 1000) continue;

    const lat = Number(row?.location?.latitude);
    const lon = Number(row?.location?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const sensorId = String(row?.sensor?.id ?? `${lat},${lon}`);
    const previous = bySensor.get(sensorId);
    if (previous && previous.ts >= ts) continue;

    const seaLevel = sensorValue(row, 'pressure_at_sealevel');
    const rawPressure = seaLevel ?? sensorValue(row, 'pressure');
    const pressure = rawPressure !== null ? (rawPressure > 2000 ? rawPressure / 100 : rawPressure) : null;

    bySensor.set(sensorId, {
      ts,
      distanceKm: distanceKm(location.lat, location.lon, lat, lon),
      temperature: temp,
      humidity: sensorValue(row, 'humidity'),
      pressure,
    });
  }

  const stations = [...bySensor.values()].sort((a, b) => a.distanceKm - b.distanceKm).slice(0, MAX_STATIONS);
  if (!stations.length) {
    return {
      providerStatus: 'not-applicable',
      error: `Do ${SEARCH_RADIUS_KM} km není žádná aktuální stanice Sensor.Community.`,
    };
  }

  const temperature = average(stations.map((s) => s.temperature));
  const humidity = average(stations.map((s) => s.humidity));
  const pressure = average(stations.map((s) => s.pressure));
  const newestTs = Math.max(...stations.map((s) => s.ts));

  return {
    temperature,
    apparentTemperature: null,
    precipitation: null,
    observedAt: newestTs > 0 ? new Date(newestTs).toISOString() : null,
    dewPoint: calculateDewPoint(temperature, humidity),
    windSpeed: null,
    windDirection: null,
    windGust: null,
    humidity,
    pressure,
    cloudCover: null,
    visibility: null,
    uvIndex: null,
    weatherCode: null,
    distanceKm: stations[0].distanceKm,
    qualityIssues: [],
  };
}
