import { createDataset } from '../src/server/dataset';

const METADATA_BASE = 'https://opendata.chmi.cz/meteorology/climate/now/metadata/';
const DATA_BASE = 'https://opendata.chmi.cz/meteorology/climate/now/data/';
/**
 * The feed behind ČHMÚ's own station map: one file per element for the whole country, readings 10 to 30 minutes old.
 * The open data hold the same readings, but come out once an hour, so theirs are 12 to 72 minutes old.
 */
const MAP_BASE = 'https://data-provider.chmi.cz/api/data/map/klima/';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Open data come out between hh:01 and hh:03 and end at the hour before, so the first file of a day appears after 01:01 UTC. */
const FIRST_FILE_OF_DAY_MS = 65 * 60 * 1000;
const META_CACHE_TTL = 24 * 60 * 60 * 1000;
const META_RETRY_TTL = 10 * 60 * 1000;
const META_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const MISSING_FILE_TTL = 10 * 60 * 1000;
const MAX_MISSING_FILES = 2000;
const MAX_STATION_ATTEMPTS = 20;
const MAX_STATION_DISTANCE_KM = 80;
const MAX_MEASUREMENT_AGE_MS = 6 * 60 * 60 * 1000;
const MAX_GAUGE_LAG_MS = 10 * 60 * 1000;
export const MAP_STEP_MS = 10 * 60 * 1000;
/** Clocks differ by moments. A reading further ahead carries a wrong time, such as local time marked as UTC. */
const MAX_CLOCK_DIFFERENCE_MS = 5 * 60 * 1000;
/** New readings were on the map 15 to 16.5 minutes after they were taken. */
export const MAP_DELAY_MS = 16.5 * 60 * 1000;
const MAP_TTL_MS = 15 * 60 * 1000;
const MAP_KEEP_MS = 60 * 60 * 1000;
// About 270 stations answer. Far fewer means a broken file, which must not replace the last good one.
const MIN_MAP_STATIONS = 100;
/**
 * °C between the 5th and the 95th percentile of all stations. Over a year it stayed between 4 and 16. A file full of
 * zeros has none, one in tenths of a degree at least 40.
 */
const TEMPERATURE_SPREAD = { min: 1, max: 30 };
/** °C. One station changes this much between its two readings in 0.01 % of cases, another unit nearly always does. */
const MAX_MAP_DIFFERENCE = 10;
const MAX_PAIR_WAIT_MS = 30 * 60 * 1000;
/** Longer than any gap seen between the two sources. Past it the map has stopped and must not hide newer readings. */
const MAX_MAP_LAG_MS = 20 * 60 * 1000;
/**
 * Either service is enough for the temperature, so neither may keep the whole of ČHMÚ off the page. Once one of them
 * has it, the other one is waited for until this long after the request, or a moment when that is over already.
 * Without the open data only the rain gauge and the wind are missing.
 */
const BOTH_SERVICES_MS = 1500;
const LAST_MOMENT_MS = 100;
/** The temperature does not need the humidity file. It waits this long for it, and then the dew point comes from the models. */
const HUMIDITY_WAIT_MS = 1000;
// Against hidden stations, five neighbours beat one by 10 % and eight added nothing.
const NEARBY_THERMOMETERS = 5;
const NEARBY_DISTANCE_KM = 50;
const ATTRIBUTION = 'Data: ČHMÚ (CC BY 4.0)';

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

export function distanceKm(lat1, lon1, lat2, lon2) {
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

/** Station id -> its latest value of the element and the time it was measured. */
export type MapElement = Map<string, { value: number; time: string }>;

/** One file of the station map, or null when it is not there. `path` is like "10m/T/202612241150". */
export async function readMapFile(path: string, signal: AbortSignal): Promise<MapElement | null> {
  const response = await fetch(`${MAP_BASE}${path}`, { signal });
  if (response.status !== 200) return null;
  const readings: MapElement = new Map();
  for (const { properties } of (await response.json()).features || []) {
    const value = Number(String(properties.value ?? '').replace(',', '.') || NaN);
    const measuredAt = timestampMs(properties.lastMeasurement);
    if (Number.isFinite(value) && measuredAt !== null && measuredAt <= Date.now() + MAX_CLOCK_DIFFERENCE_MS) {
      readings.set(properties.id, { value, time: properties.lastMeasurement });
    }
  }
  return readings.size >= MIN_MAP_STATIONS ? readings : null;
}

/** The time in the addresses of the station map, in UTC. */
export function mapStamp(time: number) {
  return new Date(time).toISOString().slice(0, 16).replace(/\D/g, '');
}

async function loadMapElement(element, signal) {
  // The file of the running ten minutes can still be missing.
  for (const stepsBack of [0, 1, 2]) {
    const slot = Math.floor(Date.now() / MAP_STEP_MS - stepsBack) * MAP_STEP_MS;
    const readings = await readMapFile(`10m/${element}/${mapStamp(slot)}`, signal);
    if (readings) return readings;
  }
  throw new Error(`ČHMÚ map has no ${element}`);
}

function looksLikeTemperatures(readings: MapElement) {
  const values = [...readings.values()].map(({ value }) => value).sort((a, b) => a - b);
  const spread = values[Math.floor(values.length * 0.95)] - values[Math.floor(values.length * 0.05)];
  return spread >= TEMPERATURE_SPREAD.min && spread <= TEMPERATURE_SPREAD.max;
}

function newestAgeMs(readings) {
  return Date.now() - Math.max(...[...readings.values()].map(({ time }) => timestampMs(time)));
}

/**
 * The two files renew up to a few minutes apart. A dew point from readings ten minutes apart is off by 0.2 °C
 * on average and by 0.9 °C once in twenty, so the last matching pair serves until both files have moved on.
 */
function measuredTogether({ temperature, humidity }) {
  const shared = [...humidity.keys()].filter((id) => temperature.has(id));
  return shared.filter((id) => temperature.get(id).time === humidity.get(id).time).length > shared.length / 2;
}

/** The time most stations share. A few always lag behind. */
function commonTimeMs(readings: MapElement) {
  const counts = new Map<string, number>();
  for (const { time } of readings.values()) counts.set(time, (counts.get(time) ?? 0) + 1);
  const [time] = [...counts].reduce((most, entry) => (entry[1] > most[1] ? entry : most));
  return timestampMs(time);
}

export const chmiReadings = createDataset<{ temperature: MapElement; humidity: MapElement }>({
  ttlMs: MAP_TTL_MS,
  renewsAt: ({ temperature }) => commonTimeMs(temperature) + MAP_STEP_MS + MAP_DELAY_MS,
  keepOnErrorMs: MAP_KEEP_MS,
  load: async (previous, signal) => {
    const pendingHumidity = loadMapElement('H', signal).catch((): MapElement => new Map());
    const temperature = await loadMapElement('T', signal);
    const humidity = await Promise.race([pendingHumidity, after<MapElement>(HUMIDITY_WAIT_MS, new Map())]);
    if (!looksLikeTemperatures(temperature)) throw new Error('ČHMÚ map does not hold temperatures in °C');
    const readings = { temperature, humidity };
    return previous && !measuredTogether(readings) && newestAgeMs(previous.temperature) < MAX_PAIR_WAIT_MS ? previous : readings;
  },
});

/** The closest thermometers. Humidity comes along only when it was measured at the same time. */
function thermometersNear(stations, { temperature, humidity }) {
  return stations
    .filter((station) => station.dist <= NEARBY_DISTANCE_KM && temperature.has(station.id))
    .slice(0, NEARBY_THERMOMETERS)
    .map((station) => {
      const { value, time } = temperature.get(station.id);
      const moisture = humidity.get(station.id);
      return {
        id: station.id,
        name: station.name,
        distance: station.dist,
        elevation: station.elevation,
        time,
        temperature: value,
        humidity: moisture?.time === time ? moisture.value : null,
      };
    });
}

/** Every kind of station within reach, the closest first. */
function stationsNear(stations, lat, lon) {
  return stations
    .map(s => ({ ...s, dist: distanceKm(lat, lon, s.lat, s.lon) }))
    .filter(s => s.dist <= MAX_STATION_DISTANCE_KM)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, MAX_STATION_ATTEMPTS);
}

/** What the station map alone says: the temperature and humidity around the place, without the gauge and the wind. */
function mapAnswer(nearby) {
  return {
    station: nearby[0],
    current: nearby[0],
    history: [],
    nearby,
    fetchedAt: chmiReadings.loadedAt(),
    attribution: ATTRIBUTION,
  };
}

/** Not a failure: asking again would bring nothing. */
const NO_STATION = { providerStatus: 'not-applicable', error: `Do ${MAX_STATION_DISTANCE_KM} km není žádná stanice ČHMÚ.` };

/** The thermometers around a place from the files in memory, or null without the files. Nobody waits for a download here. */
export function stationsAtHand(lat: number, lon: number) {
  const list = chmiStations.atHand();
  const readings = chmiReadings.atHand();
  if (!list || !readings) return null;
  const nearby = thermometersNear(stationsNear(list.stations, lat, lon), readings).filter(({ time }) => measurementIsFresh({ dt: time }));
  return nearby.length ? mapAnswer(nearby) : NO_STATION;
}

/** Kelvin or Fahrenheit look like weather until compared with the same station in the open data. */
function agreesWithReport(mapped, report) {
  const same = mapped.find(({ id }) => id === report?.station.id);
  return !same || Math.abs(same.temperature - Number(report.current.temperature)) <= MAX_MAP_DIFFERENCE;
}

function after<T>(ms: number, value: T) {
  return new Promise<T>((resolve) => setTimeout(resolve, ms, value));
}

function dayStamp(offsetDays = 0) {
  return new Date(Date.now() - offsetDays * DAY_MS).toISOString().split('T')[0].replace(/-/g, '');
}

/** The day whose files hold the newest readings comes first. Right after midnight that is still yesterday. */
function openDataDays() {
  const hasTodaysFiles = Date.now() % DAY_MS >= FIRST_FILE_OF_DAY_MS;
  return hasTodaysFiles ? [dayStamp(), dayStamp(1)] : [dayStamp(1), dayStamp()];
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
  for (const day of openDataDays()) {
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

/** Everything the closest station measured at its latest reading in the open data. */
async function stationReport(thermometer, gauges, readStation) {
  const { station, values, latest } = thermometer;
  const rain = await rainNear(gauges, thermometer, readStation);
  const measurements = measurementsFromValues(values);
  const sortedTimes = Object.keys(measurements).sort().reverse();

  return {
    station: {
      id: station.id,
      wsi: station.wsi,
      name: station.name,
      distance: station.dist,
      elevation: station.elevation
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
  };
}

export default async function handler(req, res) {
  const { lat, lon } = req.query;

  if (!lat || !lon) {
    res.status(400).json({ error: 'Chybí lat nebo lon.' });
    return;
  }

  try {
    const { stations } = await chmiStations.current();

    const nearestStations = stationsNear(stations, Number(lat), Number(lon));

    if (!nearestStations.length) {
      res.status(200).json(NO_STATION);
      return;
    }

    // Both searches usually end at the same station, whose file has over 100 KB.
    const files = new Map();
    const readStation = (station, day) => {
      const key = `${station.wsi}-${day}`;
      if (!files.has(key)) files.set(key, fetchStationData(station, day));
      return files.get(key);
    };
    const gauges = nearestStations.filter((station) => station.hasGauge);
    // Usually the one that is needed, so its download need not wait for the thermometer.
    if (gauges.length) readStation(gauges[0], openDataDays()[0]).catch(() => undefined);

    // More than a third of the stations are bare rain gauges, and the closest one often is.
    const thermometers = nearestStations.filter((station) => station.hasThermometer);
    const startedAt = Date.now();
    const pendingReport = firstMeasuring(thermometers, 'T', readStation)
      .then((closest) => closest && stationReport(closest, gauges, readStation))
      .catch(() => null);
    const pendingMap = chmiReadings.current().then((readings) => thermometersNear(nearestStations, readings), () => []);
    await Promise.race([pendingReport.then((report) => report ?? pendingMap), pendingMap.then((near) => (near.length ? near : pendingReport))]);
    const patienceMs = Math.max(LAST_MOMENT_MS, startedAt + BOTH_SERVICES_MS - Date.now());
    const [report, mapped] = await Promise.all([
      Promise.race([pendingReport, after(patienceMs, null)]),
      Promise.race([pendingMap, after(patienceMs, [])]),
    ]);
    const newestReport = timestampMs(report?.current.time);
    const nearby = agreesWithReport(mapped, report)
      ? mapped.filter(({ time }) => measurementIsFresh({ dt: time }) && (newestReport === null || newestReport - timestampMs(time) <= MAX_MAP_LAG_MS))
      : [];
    if (!report && !nearby.length) throw new Error(`Nejsou dostupná čerstvá data pro stanice do ${MAX_STATION_DISTANCE_KM} km.`);

    const result = report
      ? { ...report, nearby, fetchedAt: new Date().toISOString(), attribution: ATTRIBUTION }
      : mapAnswer(nearby);

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json(result);
  } catch (error) {
    res.status(502).json({ error: 'ČHMÚ data jsou nedostupná.', detail: error.message });
  }
}
