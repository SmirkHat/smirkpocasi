import { parsePragueTime } from '../src/utils/weatherMath';
import { hasFlowOutlook } from '../src/server/riverOutlook';
import { parseCoordinates } from './coordinates';
import { heightForecast, highestAhead } from './riverForecast';
import {
  fetchEaMapStations,
  fetchEaNearby,
  fetchHubeauMapStations,
  fetchHubeauNearby,
  fetchUsgsMapStations,
  fetchUsgsNearby,
  fetchImgwMapStations,
  fetchImgwNearby,
  fetchOpwMapStations,
  fetchOpwNearby,
  fetchWscMapStations,
  fetchWscNearby,
  fetchBafuMapStations,
  fetchBafuNearby,
  FR_BOUNDS,
  UK_BOUNDS,
  US_BOUNDS,
  PL_BOUNDS,
  IE_BOUNDS,
  CA_BOUNDS,
  CH_BOUNDS,
} from './hydroIntl';
import { createDataset } from '../src/server/dataset';
import { expiresAfter, sharedRun } from '../src/server/sharedRuns';
import { expectedFloodLevel, type FloodForecast } from '../src/utils/riverForecast';
import { IMGW_CREDIT } from '../src/config/imgwCredit';
const OPENDATA_META_URL = 'https://opendata.chmi.cz/hydrology/now/metadata/meta1.json';
const OPENDATA_DATA_BASE = 'https://opendata.chmi.cz/hydrology/now/data/';
const INPOCASI_HYDRO_URL = 'https://www.in-pocasi.cz/stavy-rek/ajax/stations.json.php';
const PEGEL_STATIONS_URL =
  'https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations.json?includeTimeseries=true&includeCurrentMeasurement=true&includeCharacteristicValues=true';
const PEGEL_BASE = 'https://www.pegelonline.wsv.de/webservices/rest-api/v2';
const SHMU_GEOJSON_URL = 'https://www.shmu.sk/popups/hydro/vodne_toky/hydro_stations_geojson.php';
const SHMU_OVERVIEW_URL = 'https://www.shmu.sk/sk/?page=1&id=hydro_vod_all';
const SHMU_TOOLTIP_URL = 'https://www.shmu.sk/popups/hydro/vodne_toky/tooltip.php';
const SHMU_DETAIL_URL = 'https://www.shmu.sk/sk/?page=1&id=hydro_vod_all&station_id=';
const SHMU_UA = { 'User-Agent': 'SmirkPocasi/1.0', Accept: 'text/html,application/json' };

const META_CACHE_TTL = 60 * 60 * 1000;
const META_KEEP_MS = 24 * 60 * 60 * 1000;
const INPOCASI_TTL = 5 * 60 * 1000;
const PEGEL_TTL = 15 * 60 * 1000;
// The same file carries the current flood level, so it must not be cached like coordinates.
const SHMU_GEO_TTL = 5 * 60 * 1000;
const SHMU_LEVELS_TTL = 5 * 60 * 1000;
const STATION_TTL = 5 * 60 * 1000;
const STATION_TIMEOUT_MS = 5000;

const MAX_STATION_KM = 150;
const PROFILES = 8;
/** Close enough to matter at home. ČHMÚ forecasts 158 gauges, about four within such a circle. */
const HOME_KM = 25;
const HOME_GAUGES = 4;
const MAX_PROFILES = 16;
const HISTORY_POINTS = 24;
/** Rivers rise within hours, and some feeds keep the last value of a dead gauge for months. */
const MAX_READING_AGE_MS = 6 * 60 * 60 * 1000;
/** In-počasí shows ČHMÚ gauges at the same coordinates; two gauges can stand 80 m apart. */
const SAME_GAUGE_KM = 0.05;
/** Map markers: keep a local radius so Praha doesn't download all of DE/SK. */
const MAP_RADIUS_KM = 180;
const MAP_MAX_MARKERS = 250;

/** Approximate Germany bbox — PEGELONLINE federal gauges (excludes most of CZ). */
const DE_BOUNDS = { latMin: 47.25, latMax: 55.1, lonMin: 5.8, lonMax: 14.35 };
/** Czechia + small border margin. */
const CZ_BOUNDS = { latMin: 48.0, latMax: 51.6, lonMin: 11.5, lonMax: 19.6 };
/** Slovakia. */
const SK_BOUNDS = { latMin: 47.7, latMax: 49.7, lonMin: 16.8, lonMax: 22.6 };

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

function inBounds(lat, lon, bounds) {
  return lat >= bounds.latMin && lat <= bounds.latMax && lon >= bounds.lonMin && lon <= bounds.lonMax;
}

function numberFrom(text) {
  const match = String(text || '').replace(',', '.').match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : null;
}

function finite(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Treat non-positive SPA thresholds as missing. */
function spaLevel(value) {
  const n = finite(value);
  return n != null && n > 0 ? n : null;
}

function downsampleSeries(points, maxPoints = HISTORY_POINTS) {
  if (!Array.isArray(points) || !points.length) return [];
  if (points.length <= maxPoints) return points;
  const step = (points.length - 1) / (maxPoints - 1);
  const out = [];
  for (let i = 0; i < maxPoints; i += 1) {
    out.push(points[Math.round(i * step)]);
  }
  return out;
}

function mapHeightHistory(raw) {
  return downsampleSeries(
    (raw || [])
      .map((row) => {
        const value = finite(row.value);
        const t = row.dt || row.timestamp;
        if (value == null || !t) return null;
        return { t, v: value };
      })
      .filter(Boolean),
  );
}

function percentOf(value, limit) {
  if (value == null || limit == null || limit <= 0) return null;
  return Math.round((value / limit) * 1000) / 10;
}

function readingTime(time) {
  // SHMÚ writes "24.12.2026 23:15", the others ISO. Both zoneless feeds are on Prague time.
  const slovak = String(time ?? '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}) (\d{1,2}:\d{2})$/);
  const text = slovak
    ? `${slovak[3]}-${slovak[2].padStart(2, '0')}-${slovak[1].padStart(2, '0')}T${slovak[4].padStart(5, '0')}`
    : time;
  return text ? parsePragueTime(text).getTime() : NaN;
}

/** A reading without a time stays: In-počasí does not say when it was taken, only whether it is old. */
function isCurrentReading(station, now = Date.now()) {
  const takenAt = readingTime(station.time);
  return !Number.isFinite(takenAt) || now - takenAt <= MAX_READING_AGE_MS;
}

function enrichMetrics(station) {
  const height = finite(station.height);
  const flow = (() => {
    const n = finite(station.flow);
    if (n == null) return null;
    const abs = Math.abs(n);
    if (abs >= 100) return Math.round(n);
    if (abs >= 10) return Math.round(n * 10) / 10;
    if (abs >= 1) return Math.round(n * 100) / 100;
    return Math.round(n * 1000) / 1000;
  })();
  const spa1 = spaLevel(station.spa1);
  const spa2 = spaLevel(station.spa2);
  const spa3 = spaLevel(station.spa3);
  const dry = spaLevel(station.dry) ?? finite(station.dry);
  const history = Array.isArray(station.history) ? station.history : [];
  let trend = null;
  if (history.length >= 2) {
    const first = history[0].v;
    const last = history[history.length - 1].v;
    if (Number.isFinite(first) && Number.isFinite(last)) {
      trend = Math.round((last - first) * 10) / 10;
    }
  }
  return {
    ...station,
    height,
    flow,
    spa1,
    spa2,
    spa3,
    dry,
    trend,
    history,
  };
}

async function loadMetadata(_previous, signal) {
  const response = await fetch(OPENDATA_META_URL, { signal });
  if (!response.ok) throw new Error('Metadata fetch failed');
  const json = await response.json();
  const values = json.data?.data?.values || [];
  const stations = values.map((v) => ({
    objID: v[0],
    dbc: v[1],
    name: v[2],
    river: v[3],
    lat: Number(v[4]),
    lon: Number(v[5]),
    spaLimits: {
      spa1: spaLevel(v[10]),
      spa2: spaLevel(v[11]),
      spa3: spaLevel(v[12]),
      spa4: spaLevel(v[13]),
      dry: spaLevel(v[9]) ?? finite(v[9]),
    },
    flowLimits: { spa1: spaLevel(v[17]), spa2: spaLevel(v[18]), spa3: spaLevel(v[19]) },
    limitsApplyToFlow: v[6] === 'Q',
    hasForecast: Boolean(v[21]),
  }));
  if (!stations.length) throw new Error('Metadata are empty');
  return { stations };
}

const hydroMetadata = createDataset({ ttlMs: META_CACHE_TTL, keepOnErrorMs: META_KEEP_MS, load: loadMetadata });

async function getMetadata() {
  try {
    return await hydroMetadata.current();
  } catch (e) {
    console.error('Hydro metadata error:', e.message);
    return { stations: [] };
  }
}

/** Null when it cannot be told, because no reading or no official limit is known. That is not the same as 0. */
function computeFloodLevel(value, spa) {
  const [spa1, spa2, spa3] = [spaLevel(spa?.spa1), spaLevel(spa?.spa2), spaLevel(spa?.spa3)];
  if (value == null || (spa1 == null && spa2 == null && spa3 == null)) return null;
  if (spa3 != null && value >= spa3) return 3;
  if (spa2 != null && value >= spa2) return 2;
  if (spa1 != null && value >= spa1) return 1;
  return 0;
}

/** Flood level and limits as ČHMÚ defines them. A few gauges, mostly below dams, are judged by flow and not by height. */
export function officialFloodState(gauge, height, flow) {
  const byFlow = Boolean(gauge?.limitsApplyToFlow);
  const limits = (byFlow ? gauge?.flowLimits : gauge?.spaLimits) || {};
  const value = finite(byFlow ? flow : height);
  return {
    floodLevel: computeFloodLevel(value, limits),
    spaPct: percentOf(value, limits.spa1),
    fillReference: 'SPA1',
    // The gauge in the UI is drawn in centimetres, so flow limits have no place on it.
    spa1: byFlow ? null : limits.spa1,
    spa2: byFlow ? null : limits.spa2,
    spa3: byFlow ? null : limits.spa3,
    dry: gauge?.spaLimits?.dry ?? null,
  };
}

function gaugeAt(meta, lat, lon) {
  let nearest = null;
  let nearestKm = SAME_GAUGE_KM;
  for (const station of meta.stations) {
    const km = distanceKm(lat, lon, station.lat, station.lon);
    if (km <= nearestKm) [nearest, nearestKm] = [station, km];
  }
  return nearest;
}

async function loadStationFile(objID) {
  const response = await fetch(`${OPENDATA_DATA_BASE}${objID}.json`, { signal: AbortSignal.timeout(STATION_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Hydro station HTTP ${response.status}`);
  return response.json();
}

/** The highest flood level counts, whether the gauge is judged by height or by flow. */
function officialForecast(station, rowsOf, height, time) {
  const forecast = heightForecast(rowsOf('H_F'), { time, height }, station.spaLimits);
  if (!forecast) return null;
  const { floodLevel } = officialFloodState(station, forecast.peak.v, highestAhead(rowsOf('Q_F'))?.v);
  return { ...forecast, floodLevel };
}

async function fetchOpenDataStation(station) {
  try {
    const { objID } = station;
    const json = await sharedRun(`hydro-${objID}`, station, () => loadStationFile(objID), expiresAfter(STATION_TTL));
    const series = json.objList?.[0]?.tsList || [];
    const rowsOf = (id) => series.find((s) => s.tsConID === id)?.tsData || [];
    const [heightSeries, flowSeries, tempSeries] = ['H', 'Q', 'TH'].map(rowsOf);
    if (!heightSeries.length && !flowSeries.length && !tempSeries.length) return null;

    const latestHeight = heightSeries[heightSeries.length - 1];
    const latestFlow = flowSeries[flowSeries.length - 1];
    const latestTemp = tempSeries[tempSeries.length - 1];
    const height = latestHeight?.value != null ? Number(latestHeight.value) : null;
    const flow = latestFlow?.value != null ? Number(latestFlow.value) : null;
    const waterTemperature = latestTemp?.value != null ? Number(latestTemp.value) : null;
    const time = latestHeight?.dt || latestFlow?.dt || latestTemp?.dt || null;

    return enrichMetrics({
      id: station.objID,
      hasFlowOutlook: hasFlowOutlook(station) || undefined,
      name: station.name,
      river: station.river,
      lat: finite(station.lat),
      lon: finite(station.lon),
      height,
      flow,
      waterTemperature: Number.isFinite(waterTemperature) ? waterTemperature : null,
      time,
      ...officialFloodState(station, height, flow),
      history: mapHeightHistory(heightSeries),
      forecast: officialForecast(station, rowsOf, height, latestHeight?.dt ?? null),
      source: 'opendata',
      attribution: 'ČHMÚ OpenData HPPS',
      country: 'CZ',
    });
  } catch {
    return null;
  }
}

function nearestGauges(stations, lat, lon, { withinKm, count }) {
  return stations
    .map((s) => ({ ...s, distance: distanceKm(lat, lon, s.lat, s.lon) }))
    .filter((s) => Number.isFinite(s.distance) && s.distance <= withinKm)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}

function forecastGauges(stations, lat, lon) {
  return nearestGauges(stations.filter((s) => s.hasForecast), lat, lon, { withinKm: HOME_KM, count: HOME_GAUGES });
}

/** Includes the gauges of the home page, which must not announce a flood level that the water page knows nothing about. */
function profileGauges(stations, lat, lon) {
  const nearest = nearestGauges(stations, lat, lon, { withinKm: MAX_STATION_KM, count: PROFILES });
  const known = new Set(nearest.map((s) => s.objID));
  return [...nearest, ...forecastGauges(stations, lat, lon).filter((s) => !known.has(s.objID))];
}

/** The highest flood level that ČHMÚ expects around a place, for the home page. Null also when nobody could tell. */
export async function floodForecastNearby(lat: number, lon: number): Promise<FloodForecast | null> {
  const { stations } = await getMetadata();
  const readings = await Promise.all(
    forecastGauges(stations, lat, lon).map(async (gauge) => {
      const reading = await fetchOpenDataStation(gauge);
      return reading && isCurrentReading(reading) && expectedFloodLevel(reading) ? { ...reading, distance: Math.round(gauge.distance) } : null;
    }),
  );
  const expected = readings.filter((reading) => reading !== null);
  if (!expected.length) return null;
  const { name, river, distance, height, time, floodLevel, spa1, spa2, spa3, forecast } = expected.reduce((worst, reading) =>
    reading.forecast.floodLevel > worst.forecast.floodLevel ? reading : worst,
  );
  const { issuedAt, peak } = forecast;
  return { name, river, distance, height, time, floodLevel, spa1, spa2, spa3, forecast: { issuedAt, peak, floodLevel: forecast.floodLevel } };
}

const inpocasiGauges = createDataset<any[]>({
  ttlMs: INPOCASI_TTL,
  load: async (_previous, signal) => {
    const response = await fetch(INPOCASI_HYDRO_URL, {
      signal,
      headers: { Accept: 'application/json', 'User-Agent': 'SmirkPocasi/1.0' },
    });
    if (!response.ok) throw new Error(`In-počasí HTTP ${response.status}`);
    const json = await response.json();
    return Array.isArray(json.points) ? json.points : [];
  },
});

/** The feed's `z` looks like a flood level but is not: every non-zero one compared with ČHMÚ's limits was false. */
function parseInpocasiPoint(p, lat, lon, meta) {
  if (p.old) return null;
  const slat = finite(p.lat);
  const slon = finite(p.lng);
  if (slat == null || slon == null) return null;
  const rawName = String(p.name || '');
  const parts = rawName.split(':').map((s) => s.trim());
  const river = parts.length > 1 ? parts[0] : '';
  const name = parts.length > 1 ? parts.slice(1).join(':') : rawName;
  const height = p.h != null ? Number(p.h) : null;
  const flow = p.p != null ? Number(p.p) : null;
  if (height == null && flow == null) return null;
  const dist =
    Number.isFinite(lat) && Number.isFinite(lon) ? distanceKm(lat, lon, slat, slon) : null;
  return enrichMetrics({
    id: `inpocasi-${p.id}`,
    name,
    river,
    lat: slat,
    lon: slon,
    height,
    flow,
    time: null,
    ...officialFloodState(gaugeAt(meta, slat, slon), height, flow),
    history: [],
    waterTemperature: p.t != null ? Number(p.t) : null,
    source: 'in-pocasi',
    attribution: 'In-počasí (stavy řek)',
    country: 'CZ',
    _dist: dist,
  });
}

async function fetchInpocasiHydro(lat, lon, meta) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  try {
    const points = await inpocasiGauges.current();
    return points
      .map((p) => parseInpocasiPoint(p, lat, lon, meta))
      .filter(Boolean)
      .filter((s) => s._dist != null && s._dist <= MAX_STATION_KM)
      .sort((a, b) => a._dist - b._dist)
      .slice(0, 12);
  } catch {
    return [];
  }
}

/** CZ In-počasí gauges for the map. */
async function fetchInpocasiMapStations(lat, lon, meta) {
  try {
    const points = await inpocasiGauges.current();
    return points
      .map((p) => parseInpocasiPoint(p, lat, lon, meta))
      .filter((s) => s && (s._dist == null || s._dist <= MAP_RADIUS_KM));
  } catch {
    return [];
  }
}

const pegelStations = createDataset<any[]>({
  ttlMs: PEGEL_TTL,
  load: async (_previous, signal) => {
    const response = await fetch(PEGEL_STATIONS_URL, {
      signal,
      headers: { Accept: 'application/json', 'User-Agent': 'SmirkPocasi/1.0' },
    });
    if (!response.ok) throw new Error(`PEGELONLINE HTTP ${response.status}`);
    const json = await response.json();
    return Array.isArray(json) ? json : [];
  },
});

function pegelChar(timeseries, shortname) {
  const chars = timeseries?.characteristicValues || [];
  const hit = chars.find((c) => c.shortname === shortname);
  return finite(hit?.value);
}

async function fetchPegelHistory(uuid) {
  try {
    const response = await fetch(`${PEGEL_BASE}/stations/${uuid}/W/measurements.json?start=P1D`, {
      headers: { Accept: 'application/json', 'User-Agent': 'SmirkPocasi/1.0' },
    });
    if (!response.ok) return [];
    const json = await response.json();
    return mapHeightHistory(Array.isArray(json) ? json : []);
  } catch {
    return [];
  }
}

function mapPegelStation(s, lat, lon) {
  const slat = finite(s.latitude);
  const slon = finite(s.longitude);
  if (slat == null || slon == null) return null;
  // Canal and reservoir gauges report metres above sea level, which would read as a few centimetres of water.
  const wSeries = (s.timeseries || []).find((t) => t.shortname === 'W' && t.unit === 'cm');
  const height = finite(wSeries?.currentMeasurement?.value);
  if (height == null) return null;
  const dist =
    Number.isFinite(lat) && Number.isFinite(lon) ? distanceKm(lat, lon, slat, slon) : null;
  const mhw = pegelChar(wSeries, 'MHW');
  const mnw = pegelChar(wSeries, 'MNW');
  const flowSeries = (s.timeseries || []).find((t) => t.shortname === 'Q');
  const tempSeries = (s.timeseries || []).find((t) => t.shortname === 'WT');
  return {
    uuid: s.uuid,
    name: s.longname || s.shortname,
    river: s.water?.longname || s.water?.shortname || '',
    lat: slat,
    lon: slon,
    height,
    flow: finite(flowSeries?.currentMeasurement?.value),
    waterTemperature: finite(tempSeries?.currentMeasurement?.value),
    time: wSeries?.currentMeasurement?.timestamp || null,
    // PEGELONLINE publishes long-term water marks, not the flood stages the German states declare.
    floodLevel: null,
    spaPct: percentOf(height, mhw),
    fillReference: 'MHW',
    spa1: null,
    spa2: null,
    spa3: null,
    dry: mnw,
    source: 'pegelonline',
    attribution: 'PEGELONLINE (WSV)',
    country: 'DE',
    _dist: dist,
  };
}

async function fetchPegelonlineNearby(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  if (!inBounds(lat, lon, DE_BOUNDS) && distanceKm(lat, lon, 51.0, 10.5) > 220) return [];

  try {
    const all = await pegelStations.current();
    const nearby = all
      .map((s) => mapPegelStation(s, lat, lon))
      .filter(Boolean)
      .filter((s) => s._dist != null && s._dist <= MAX_STATION_KM)
      .sort((a, b) => a._dist - b._dist)
      .slice(0, 8);

    const withHistory = await Promise.all(
      nearby.map(async (station) => {
        const history = await fetchPegelHistory(station.uuid);
        return enrichMetrics({ ...station, id: `pegel-${station.uuid}`, history });
      }),
    );
    return withHistory;
  } catch (e) {
    console.error('PEGELONLINE error:', e.message);
    return [];
  }
}

/** PEGELONLINE gauges for the map (no per-station history). */
async function fetchPegelMapStations(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  if (!inBounds(lat, lon, DE_BOUNDS) && distanceKm(lat, lon, 51.0, 10.5) > 220) return [];
  try {
    const all = await pegelStations.current();
    return all
      .map((s) => {
        const raw = mapPegelStation(s, lat, lon);
        if (!raw) return null;
        if (raw._dist != null && raw._dist > MAP_RADIUS_KM) return null;
        return enrichMetrics({ ...raw, id: `pegel-${raw.uuid}`, history: [] });
      })
      .filter(Boolean);
  } catch (e) {
    console.error('PEGELONLINE map error:', e.message);
    return [];
  }
}

async function loadShmuGeojson(_previous, signal) {
  const response = await fetch(`${SHMU_GEOJSON_URL}?ac=${Math.floor(Date.now() / 60000)}`, {
    headers: SHMU_UA,
    signal,
  });
  if (!response.ok) throw new Error(`SHMÚ GeoJSON HTTP ${response.status}`);
  const json = await response.json();
  const byId = new Map();
  for (const feature of json.features || []) {
    const id = String(feature.id ?? feature.properties?.id ?? '');
    const coords = feature.geometry?.coordinates;
    if (!id || !Array.isArray(coords) || coords.length < 2) continue;
    const lon = finite(coords[0]);
    const lat = finite(coords[1]);
    if (lat == null || lon == null) continue;
    const rawName = String(feature.properties?.name || '');
    const parts = rawName.split(' - ').map((s) => s.trim());
    const name = parts.length > 1 ? parts[0] : rawName;
    const river = parts.length > 1 ? parts.slice(1).join(' - ') : '';
    byId.set(id, {
      id,
      name,
      river,
      lat,
      lon,
      // `pa` is SHMÚ's own flood stage: their map colours stations by it. Status 0 means the gauge is switched off.
      floodLevel: Number(feature.properties?.status) === 0 ? null : finite(feature.properties?.pa),
    });
  }
  return byId;
}

async function loadShmuLevels(_previous, signal) {
  const response = await fetch(SHMU_OVERVIEW_URL, { headers: SHMU_UA, signal });
  if (!response.ok) throw new Error(`SHMÚ overview HTTP ${response.status}`);
  const html = await response.text();
  const byId = new Map();
  const rowRe =
    /id="lsid_(\d+)"[^>]*href="[^"]*"[^>]*>([^<]+)<\/a>\s*<\/td>\s*<td[^>]*>([^<]*)<\/td>\s*<td[^>]*>([^<]*)<\/td>\s*<td[^>]*>([^<]*)<\/td>/g;
  let match;
  while ((match = rowRe.exec(html))) {
    const id = match[1];
    const height = numberFrom(match[5]);
    if (height == null) continue;
    byId.set(id, {
      name: match[2].trim(),
      river: match[3].trim(),
      time: match[4].trim() || null,
      height,
    });
  }
  return byId;
}

const shmuGeojson = createDataset({ ttlMs: SHMU_GEO_TTL, load: loadShmuGeojson });
const shmuLevels = createDataset({ ttlMs: SHMU_LEVELS_TTL, load: loadShmuLevels });

function parseShmuSpaFromHtml(html) {
  const spa = { spa1: null, spa2: null, spa3: null };
  const patterns = [
    { re: /1\.\s*stupeň\s*PA[^0-9]{0,120}?(\d+)\s*cm/i, key: 'spa1' },
    { re: /2\.\s*stupeň\s*PA[^0-9]{0,120}?(\d+)\s*cm/i, key: 'spa2' },
    { re: /3\.\s*stupeň\s*PA[^0-9]{0,120}?(\d+)\s*cm/i, key: 'spa3' },
  ];
  for (const { re, key } of patterns) {
    const m = html.match(re);
    if (m) spa[key] = spaLevel(m[1]);
  }
  return spa;
}

function parseShmuHistoryFromTooltip(html) {
  const serie = html.match(/var\s+base_serie\s*=\s*\{([\s\S]*?)\};/);
  if (!serie) return [];
  const dataMatch = serie[1].match(/data:(\[[\s\S]*\])/);
  if (!dataMatch) return [];
  const pairs = [];
  const pairRe = /\[(\d+),(-?\d+(?:\.\d+)?)\]/g;
  let m;
  while ((m = pairRe.exec(dataMatch[1]))) {
    pairs.push({ timestamp: new Date(Number(m[1])).toISOString(), value: Number(m[2]) });
  }
  return mapHeightHistory(pairs);
}

function parseShmuTempFromDetail(html) {
  const m = html.match(
    /headers="h_vodny_stav"\s*>\s*[^<]*<\/td>\s*<td[^>]*headers="h_teplota_vody"\s*>\s*([^<]+)/,
  );
  return m ? numberFrom(m[1]) : null;
}

/** Kept separately, so that one failed page does not cost the other one's data. */
async function readShmuPage(id, station, url, parsePage) {
  const run = async () => {
    const response = await fetch(url, { headers: SHMU_UA, signal: AbortSignal.timeout(STATION_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parsePage(await response.text());
  };
  return sharedRun(id, station, run, expiresAfter(STATION_TTL)).catch((e) => {
    console.error(`SHMÚ ${id}:`, e.message);
    return null;
  });
}

async function enrichShmuStation(base) {
  const id = base.shmuId || String(base.id).replace(/^shmu-/, '');
  const [history, detail] = await Promise.all([
    readShmuPage(`shmu-history-${id}`, base, `${SHMU_TOOLTIP_URL}?id=${id}&ac=${Math.floor(Date.now() / 60000)}`, parseShmuHistoryFromTooltip),
    readShmuPage(`shmu-detail-${id}`, base, `${SHMU_DETAIL_URL}${id}`, (html) => ({
      spa: parseShmuSpaFromHtml(html),
      waterTemperature: parseShmuTempFromDetail(html),
    })),
  ]);
  const spa = detail?.spa ?? { spa1: null, spa2: null, spa3: null };

  const height = finite(base.height);
  return enrichMetrics({
    ...base,
    id: `shmu-${id}`,
    spa1: spa.spa1,
    spa2: spa.spa2,
    spa3: spa.spa3,
    dry: null,
    history: history ?? [],
    waterTemperature: detail?.waterTemperature ?? null,
    floodLevel: base.floodLevel ?? computeFloodLevel(height, spa),
    spaPct: percentOf(height, spa.spa1),
    fillReference: 'SPA1',
    source: 'shmu',
    attribution: 'SHMÚ',
    country: 'SK',
  });
}

async function fetchShmuNearby(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  if (!inBounds(lat, lon, SK_BOUNDS) && distanceKm(lat, lon, 48.7, 19.5) > 220) return [];

  try {
    const [geo, levels] = await Promise.all([shmuGeojson.current(), shmuLevels.current()]);
    const nearby = [];
    for (const [id, station] of geo) {
      const dist = distanceKm(lat, lon, station.lat, station.lon);
      if (!Number.isFinite(dist) || dist > MAX_STATION_KM) continue;
      const level = levels.get(id);
      const height = level?.height ?? null;
      if (height == null) continue;
      nearby.push({
        shmuId: id,
        name: level?.name || station.name,
        river: level?.river || station.river,
        lat: station.lat,
        lon: station.lon,
        height,
        flow: null,
        time: level?.time || null,
        floodLevel: station.floodLevel,
        _dist: dist,
      });
    }
    nearby.sort((a, b) => a._dist - b._dist);
    const top = nearby.slice(0, 8);
    return Promise.all(top.map((s) => enrichShmuStation(s)));
  } catch (e) {
    console.error('SHMÚ nearby error:', e.message);
    return [];
  }
}

async function fetchShmuMapStations(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  if (!inBounds(lat, lon, SK_BOUNDS) && distanceKm(lat, lon, 48.7, 19.5) > 220) {
    return [];
  }

  try {
    const [geo, levels] = await Promise.all([shmuGeojson.current(), shmuLevels.current()]);
    const out = [];
    for (const [id, station] of geo) {
      const dist = distanceKm(lat, lon, station.lat, station.lon);
      if (!Number.isFinite(dist) || dist > MAP_RADIUS_KM) continue;
      const level = levels.get(id);
      const height = level?.height ?? null;
      out.push(
        enrichMetrics({
          id: `shmu-${id}`,
          name: level?.name || station.name,
          river: level?.river || station.river,
          lat: station.lat,
          lon: station.lon,
          height,
          flow: null,
          time: level?.time || null,
          floodLevel: station.floodLevel,
          spa1: null,
          spa2: null,
          spa3: null,
          dry: null,
          history: [],
          source: 'shmu',
          attribution: 'SHMÚ',
          country: 'SK',
          _dist: dist,
        }),
      );
    }
    return out;
  } catch (e) {
    console.error('SHMÚ map error:', e.message);
    return [];
  }
}

function stationKey(s) {
  return `${String(s.name || '').toLowerCase()}|${String(s.river || '').toLowerCase()}`;
}

function mergeStations(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const s of list) {
      if (!s) continue;
      const key = stationKey(s);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(s);
    }
  }
  return out.sort((a, b) => (a._dist ?? 999) - (b._dist ?? 999));
}

function toMapMarker(s) {
  const lat = finite(s.lat);
  const lon = finite(s.lon);
  if (lat == null || lon == null) return null;
  return {
    id: s.id,
    name: s.name,
    river: s.river || '',
    lat,
    lon,
    height: finite(s.height),
    flow: finite(s.flow),
    floodLevel: finite(s.floodLevel),
    spaPct: finite(s.spaPct),
    source: s.source || '',
    country: s.country || '',
  };
}

function buildAttribution(stations) {
  const sources = new Set(stations.map((s) => s.source).filter(Boolean));
  const parts = [];
  if (sources.has('opendata')) parts.push('ČHMÚ OpenData HPPS');
  if (sources.has('in-pocasi')) parts.push('In-počasí');
  if (sources.has('pegelonline')) parts.push('PEGELONLINE (WSV)');
  if (sources.has('shmu')) parts.push('SHMÚ');
  if (sources.has('hubeau')) parts.push("Hub'Eau");
  if (sources.has('ea')) parts.push('Environment Agency');
  if (sources.has('usgs')) parts.push('USGS');
  if (sources.has('imgw')) parts.push('IMGW-PIB');
  if (sources.has('opw')) parts.push('OPW');
  if (sources.has('wsc')) parts.push('Water Survey of Canada');
  if (sources.has('bafu')) parts.push('BAFU/FOEN');
  const names = parts.join(' / ') || 'Hydrologie';
  return sources.has('imgw') ? `${names}. ${IMGW_CREDIT}` : names;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    const place = parseCoordinates(req.query);
    if (!place) return res.status(400).json({ error: 'Chybí platné lat nebo lon.' });
    const { lat, lon } = place;

    // Activate each network only when the point is in/near that country — not "all of CZ → SK+PL+DE".
    const wantCz = inBounds(lat, lon, CZ_BOUNDS);
    const wantDe =
      inBounds(lat, lon, DE_BOUNDS) || distanceKm(lat, lon, 51.0, 10.5) <= 220;
    const wantSk =
      inBounds(lat, lon, SK_BOUNDS) || distanceKm(lat, lon, 48.7, 19.5) <= 180;
    const wantFr =
      inBounds(lat, lon, FR_BOUNDS) || distanceKm(lat, lon, 46.5, 2.5) <= 320;
    const wantUk =
      inBounds(lat, lon, UK_BOUNDS) || distanceKm(lat, lon, 54.0, -2.5) <= 350;
    const wantUs =
      inBounds(lat, lon, US_BOUNDS) || distanceKm(lat, lon, 39.5, -98.0) <= 800;
    const wantPl =
      inBounds(lat, lon, PL_BOUNDS) || distanceKm(lat, lon, 52.0, 19.5) <= 220;
    const wantIe =
      inBounds(lat, lon, IE_BOUNDS) || distanceKm(lat, lon, 53.4, -8.0) <= 280;
    const wantCa =
      inBounds(lat, lon, CA_BOUNDS) || distanceKm(lat, lon, 56.0, -96.0) <= 1200;
    const wantCh =
      inBounds(lat, lon, CH_BOUNDS) || distanceKm(lat, lon, 46.8, 8.2) <= 180;

    const tasks = [];

    if (wantCz) {
      tasks.push((async () => {
        const meta = await getMetadata();
        // Started here so it does not wait for the station files. Failures end as an empty list inside.
        const extrasPending = fetchInpocasiHydro(lat, lon, meta);
        const stations = await Promise.all(
          profileGauges(meta.stations, lat, lon).map(async (station) => {
            const reading = await fetchOpenDataStation(station);
            return reading && { ...reading, _dist: station.distance };
          }),
        );

        let profiles = stations.filter(Boolean);
        // Only the others may be cut off: a nearer one must not push out a gauge with a forecast.
        const known = new Set(profiles.map(stationKey));
        const others = (await extrasPending).filter((s) => !known.has(stationKey(s)));
        profiles = mergeStations(profiles, others.slice(0, MAX_PROFILES - profiles.length));
        const mapStations = await fetchInpocasiMapStations(lat, lon, meta);
        return { profiles, mapStations };
      })());
    }

    if (wantDe) {
      tasks.push((async () => {
        const [profiles, mapStations] = await Promise.all([
          fetchPegelonlineNearby(lat, lon),
          fetchPegelMapStations(lat, lon),
        ]);
        return { profiles: profiles.slice(0, 16), mapStations };
      })());
    }

    if (wantSk) {
      tasks.push((async () => {
        const [profiles, mapStations] = await Promise.all([
          fetchShmuNearby(lat, lon),
          fetchShmuMapStations(lat, lon),
        ]);
        return { profiles: profiles.slice(0, 20), mapStations };
      })());
    }

    if (wantFr) {
      tasks.push((async () => {
        const [profiles, mapStations] = await Promise.all([
          fetchHubeauNearby(lat, lon),
          fetchHubeauMapStations(lat, lon),
        ]);
        return { profiles: profiles.slice(0, 24), mapStations };
      })());
    }

    if (wantUk) {
      tasks.push((async () => {
        const [profiles, mapStations] = await Promise.all([
          fetchEaNearby(lat, lon),
          fetchEaMapStations(lat, lon),
        ]);
        return { profiles: profiles.slice(0, 24), mapStations };
      })());
    }

    if (wantUs) {
      tasks.push((async () => {
        const [profiles, mapStations] = await Promise.all([
          fetchUsgsNearby(lat, lon),
          fetchUsgsMapStations(lat, lon),
        ]);
        return { profiles: profiles.slice(0, 24), mapStations };
      })());
    }

    if (wantPl) {
      tasks.push((async () => {
        const [profiles, mapStations] = await Promise.all([
          fetchImgwNearby(lat, lon),
          fetchImgwMapStations(lat, lon),
        ]);
        return { profiles: profiles.slice(0, 24), mapStations };
      })());
    }

    if (wantIe) {
      tasks.push((async () => {
        const [profiles, mapStations] = await Promise.all([
          fetchOpwNearby(lat, lon),
          fetchOpwMapStations(lat, lon),
        ]);
        return { profiles: profiles.slice(0, 24), mapStations };
      })());
    }

    if (wantCa) {
      tasks.push((async () => {
        const [profiles, mapStations] = await Promise.all([
          fetchWscNearby(lat, lon),
          fetchWscMapStations(lat, lon),
        ]);
        return { profiles: profiles.slice(0, 24), mapStations };
      })());
    }

    if (wantCh) {
      tasks.push((async () => {
        const [profiles, mapStations] = await Promise.all([
          fetchBafuNearby(lat, lon),
          fetchBafuMapStations(lat, lon),
        ]);
        return { profiles: profiles.slice(0, 24), mapStations };
      })());
    }

    const parts = await Promise.all(tasks);
    let valid = [];
    const mapLists = [];
    for (const part of parts) {
      if (part.profiles?.length) valid = mergeStations(valid, part.profiles.filter((s) => isCurrentReading(s)));
      if (part.mapStations?.length) mapLists.push(part.mapStations.filter((s) => isCurrentReading(s)));
    }

    if (!valid.length && !mapLists.some((list) => list.length)) {
      return res.status(502).json({ error: 'Hydro data unavailable' });
    }

    // Prefer detailed profiles on the map when they overlap bulk markers.
    const mapStations = mergeStations(valid, ...mapLists)
      .map(toMapMarker)
      .filter(Boolean)
      .slice(0, MAP_MAX_MARKERS);

    const attributionSources = [...valid, ...mapStations];

    return res.status(200).json({
      profiles: valid,
      stations: valid,
      mapStations,
      attribution: buildAttribution(attributionSources),
      updated: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(502).json({ error: error.message || 'Hydro fetch failed' });
  }
}
