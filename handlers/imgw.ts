import { IMGW_CREDIT } from '../src/config/imgwCredit';
import { createDataset } from '../src/server/dataset';

/** Every station with its position and altitude, 520 kB. Each value carries its own time, in UTC. */
const STATIONS_URL = 'https://danepubliczne.imgw.pl/api/data/meteo';
const MINUTE_MS = 60 * 1000;
/** Temperature changes every 20 minutes and comes out 41 minutes after the measurement. */
const TEMPERATURE_STEP_MS = 20 * MINUTE_MS;
const TEMPERATURE_DELAY_MS = 41 * MINUTE_MS;
/** Some sensors have been silent for months, but stay in the file with their last value. */
const MAX_AGE_MS = 90 * MINUTE_MS;
const NEARBY_THERMOMETERS = 3;
const NEARBY_DISTANCE_KM = 50;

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

function num(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** "2026-12-25 06:20:00" is UTC, although nothing in the file says so. */
function utcTime(value) {
  const time = Date.parse(`${String(value).replace(' ', 'T')}Z`);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function isRecent(time) {
  return time !== null && Date.now() - Date.parse(time) <= MAX_AGE_MS;
}

/** "SZKLARSKA PORĘBA" → "Szklarska Poręba", "ŚWIERADÓW-ZDRÓJ II" → "Świeradów-Zdrój II". */
function readableName(name) {
  return name.trim().toLowerCase()
    .replace(/(?<=^|[\s-])\p{L}/gu, (letter) => letter.toUpperCase())
    .replace(/(?<=\s)Ii+$/, (numeral) => numeral.toUpperCase());
}

/** One sensor of a station can fail alone: Tarnów sent the humidity of June with the temperature of December. */
const OTHER_VALUES = {
  humidity: 'wilgotnosc_wzgledna',
  windSpeed: 'wiatr_srednia_predkosc',
  windDirection: 'wiatr_kierunek',
  windGust: 'wiatr_poryw_10min',
};

function recentValues(others) {
  return Object.fromEntries(others.map(({ name, value, time }) => [name, isRecent(time) ? value : null]));
}

function readStation(row) {
  const station = {
    id: row.kod_stacji,
    name: readableName(row.nazwa_stacji ?? ''),
    lat: num(row.lat),
    lon: num(row.lon),
    altitude: num(row.wysokosc_npm),
    time: utcTime(row.temperatura_powietrza_data),
    temperature: num(row.temperatura_powietrza),
    others: Object.entries(OTHER_VALUES).map(([name, key]) => ({ name, value: num(row[key]), time: utcTime(row[`${key}_data`]) })),
  };
  // Without its altitude the frost of a summit would pass for the air in the valley.
  return [station.lat, station.lon, station.altitude, station.time, station.temperature].includes(null) ? [] : [station];
}

const polishStations = createDataset<{ stations: ReturnType<typeof readStation>; measuredAt: number }>({
  ttlMs: TEMPERATURE_STEP_MS,
  renewsAt: ({ measuredAt }) => measuredAt + TEMPERATURE_STEP_MS + TEMPERATURE_DELAY_MS,
  keepOnErrorMs: MAX_AGE_MS,
  load: async (_previous, signal) => {
    const response = await fetch(STATIONS_URL, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const stations = (await response.json()).flatMap(readStation);
    if (!stations.length) throw new Error('Soubor IMGW je prázdný.');
    const times = stations.map(({ time }) => Date.parse(time)).sort((a, b) => a - b);
    // The median is the time of the whole network: a few stations are months behind.
    return { stations, measuredAt: times[Math.floor(times.length / 2)] };
  },
});

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const url = new URL(req.url, 'http://localhost');
  const lat = Number(url.searchParams.get('lat') ?? req.query?.lat);
  const lon = Number(url.searchParams.get('lon') ?? req.query?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ error: 'Chybí lat nebo lon.' });
  }

  try {
    const { stations } = await polishStations.current();
    const measured = stations
      .filter(({ time }) => isRecent(time))
      .map(({ others, ...station }) => ({ ...station, ...recentValues(others), distance: distanceKm(lat, lon, station.lat, station.lon) }))
      .sort((a, b) => a.distance - b.distance);
    const nearest = measured[0];
    if (!nearest) throw new Error('Žádná IMGW stanice s daty.');

    return res.status(200).json({
      station: nearest,
      // Rain stays out: the rules for gauges were only checked with the Czech ones.
      current: nearest,
      nearby: measured.filter(({ distance }) => distance <= NEARBY_DISTANCE_KM).slice(0, NEARBY_THERMOMETERS),
      attribution: IMGW_CREDIT,
      // Without it the file in memory would lend its answer the time of this moment, and old weather would look new.
      fetchedAt: polishStations.loadedAt(),
    });
  } catch (error) {
    return res.status(502).json({ error: 'IMGW data jsou nedostupná.', detail: error.message });
  }
}
