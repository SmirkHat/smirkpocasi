/** Pure consensus math + result builder (client + server). */
import { openMeteoRainChanceAt, openMeteoTemperatureAt } from '../api/normalizers/openmeteo';
import { PROVIDERS } from '../config/providers';
import { extractForecastSeries } from './forecastSeries';
import { WET_HOUR_MM, weatherCodeFor } from './hourlyForecast';
import {
  ROBUST_FIELD,
  partitionOutliers,
  robustAggregate,
  robustMean,
  weatherCodeConsensus,
  weightedCircularMean,
  weightedMean,
  weightedStandardDeviation,
} from './robustAggregate';
import {
  calculateAbsoluteHumidity,
  calculateApparentTemperature,
  calculateDewPoint,
  calculateRelativeHumidity,
  calculateVaporPressureDeficit,
  calculateWetBulbTemperature,
  iconNameToWeatherCode,
  inferWeatherCode,
  normalizeWmoWeatherCode,
  numberOrNull,
  toLocalDayMinutes,
} from './weatherMath';

const FIELDS = [
  'temperature',
  'apparentTemperature',
  'dewPoint',
  'precipitation',
  'precipitationProbability',
  'windSpeed',
  'windDirection',
  'windGust',
  'humidity',
  'pressure',
  'cloudCover',
  'fogArea',
  'visibility',
  'uvIndex',
];
export const OBSERVATION_SOURCE_IDS = new Set([
  'opensensemap',
  'sensorcommunity',
  'chmi',
  'aviation',
  'brightsky',
  'shmu',
  'geosphere',
  'imgw',
  'netatmo',
  'wunderground',
  'inpocasi',
]);
/**
 * How much a reading counts next to one from ČHMÚ. Polish ones are 40 to 60 minutes old: at 116 hidden Czech stations
 * three of them cut the error by 1.2 % at half weight and by 0.8 % at full weight.
 */
const STATION_TRUST = { imgw: 0.5, opensensemap: 0.4, sensorcommunity: 0.4, inpocasi: 0.4, netatmo: 0.4, wunderground: 0.4 };
/** Networks that send several stations at once. */
const NETWORK_NAMES = { chmi: 'ČHMÚ', imgw: 'IMGW' };
const OBSERVATION_BLEND_FIELDS = ['temperature', 'dewPoint'];
const OBSERVATION_MAX_AGE_MINUTES = 90;
/** Clocks differ by moments. A reading further ahead carries a wrong time, such as local time marked as UTC. */
const OBSERVATION_MAX_AHEAD_MINUTES = 5;
export const OBSERVATION_MAX_DISTANCE_KM = 50;
/**
 * How far a reading reaches, and how much the models count next to it. Fitted on 98 hidden ČHMÚ stations in four
 * fortnights, then checked on 123 others in five other fortnights.
 */
const STATION_REACH_KM = 15;
const STATION_REACH_METERS = 125;
const MODEL_WEIGHT = 0.3;

/** How far apart a station and a place are in what they measure: the way there and the climb count together. */
export function stationSeparation(distanceKm: number, climb: number) {
  return distanceKm / STATION_REACH_KM + Math.abs(climb) / STATION_REACH_METERS;
}

/** Departures from the models. Real inversions reach 4 °C, a sensor in the sun or a bad feed goes well past 6 °C. */
const MAX_DEPARTURE = 6;
/**
 * °C. With four or more readings, one this far from every other is taken for a broken sensor. At hidden stations over a
 * year that costs 0.9 % of accuracy while all stations work. With the closest one 5 °C off, it cuts the visits that miss
 * by over 2 °C from 17 to 11 %. The distance from the median costs three times as much for the same protection, because
 * cold valleys really differ and two stations usually show it. Two neighbours broken the same way pass as such a valley.
 */
const LONE_READING_GAP = 2.5;
const MIN_READINGS_TO_COMPARE = 4;
const RAIN_GAUGE_MAX_DISTANCE_KM = 25;
const RADAR_MAX_AGE_MINUTES = 20;
const SHORTEST_RATE_MINUTES = 10;
/**
 * %. A wet picture alone means rain only from this chance on. The scale is the consensus after the correction of its
 * odds (`oddsFactor` in ROBUST_FIELD), so a plain average of 62 % is 40 % here. On 84 days over a year it rained in
 * 6 % of the wet pictures below a chance of 10 %, in 28 % at 10-40 % and in 67 % above.
 */
const RADAR_ALONE_MIN_CHANCE = 40;
/** °C. Up to here snow stays unmeasured in unheated gauges, and light snowfall is faint on the radar. */
const SNOW_POSSIBLE_UP_TO = 2;
/** %. Echo in frost with a smaller chance than this came with precipitation in one visit out of ten (n 280). */
const SNOW_ECHO_MIN_CHANCE = 20;
const THUNDERSTORM_FROM_CODE = 95;
/** °C per metre. The closest thermometer is often in a valley or on a hill, 100 m off or more. */
const LAPSE_RATE = 0.0065;
const PRECIPITATION_WEATHER_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]);
const FIELD_LIMITS = {
  temperature: [-70, 60],
  apparentTemperature: [-85, 75],
  dewPoint: [-85, 45],
  precipitation: [0, 250],
  precipitationProbability: [0, 100],
  windSpeed: [0, 250],
  windDirection: [0, 360],
  windGust: [0, 350],
  humidity: [0, 100],
  pressure: [870, 1085],
  cloudCover: [0, 100],
  fogArea: [0, 100],
  visibility: [0, 100000],
  uvIndex: [0, 20],
};
const OUTLIER_TOLERANCE = {
  temperature: 4,
  apparentTemperature: 5,
  dewPoint: 6,
  precipitation: 25,
  precipitationProbability: 45,
  windSpeed: 18,
  windGust: 30,
  humidity: 30,
  pressure: 12,
  cloudCover: 45,
  fogArea: 45,
  visibility: 20000,
  uvIndex: 4,
};
const FIELD_LABELS = {
  temperature: 'teplota',
  apparentTemperature: 'pocitově',
  dewPoint: 'rosný bod',
  precipitation: 'srážky',
  precipitationProbability: 'pravděpodobnost srážek',
  windSpeed: 'vítr',
  windDirection: 'směr větru',
  windGust: 'nárazy větru',
  humidity: 'vlhkost',
  pressure: 'tlak',
  cloudCover: 'oblačnost',
  fogArea: 'mlha',
  visibility: 'viditelnost',
  uvIndex: 'UV',
};

function sourceWeight(source, field?: string) {
  const weight = numberOrNull(source?.fieldWeights?.[field] ?? source?.weight);
  // Stations carry weight 0, but when they are the only data left they still have to count.
  return weight !== null && weight > 0 ? weight : 1;
}

function confidenceFrom(divergence) {
  if (divergence < 1) return 'high';
  if (divergence < 2.5) return 'medium';
  return 'low';
}

function hasNumber(value) {
  return Number.isFinite(numberOrNull(value));
}

export function withDerivedMetrics(value) {
  const next = { ...value };
  const derivedFields = { ...(value?.derivedFields || {}) };

  const sunriseMins = toLocalDayMinutes(next.sunrise);
  if (sunriseMins !== null) next.sunrise = sunriseMins;
  const sunsetMins = toLocalDayMinutes(next.sunset);
  if (sunsetMins !== null) next.sunset = sunsetMins;

  if (!hasNumber(next.dewPoint)) {
    const dewPoint = calculateDewPoint(next.temperature, next.humidity);
    if (hasNumber(dewPoint)) {
      next.dewPoint = dewPoint;
      derivedFields.dewPoint = true;
    }
  }

  if (!hasNumber(next.apparentTemperature)) {
    const apparentTemperature = calculateApparentTemperature(next.temperature, next.humidity, next.windSpeed);
    if (hasNumber(apparentTemperature)) {
      next.apparentTemperature = apparentTemperature;
      derivedFields.apparentTemperature = true;
    }
  }

  if (!hasNumber(next.wetBulbTemperature)) {
    const wetBulbTemperature = calculateWetBulbTemperature(next.temperature, next.humidity);
    if (hasNumber(wetBulbTemperature)) {
      next.wetBulbTemperature = wetBulbTemperature;
      derivedFields.wetBulbTemperature = true;
    }
  }

  if (!hasNumber(next.vaporPressureDeficit)) {
    const vaporPressureDeficit = calculateVaporPressureDeficit(next.temperature, next.humidity);
    if (hasNumber(vaporPressureDeficit)) {
      next.vaporPressureDeficit = vaporPressureDeficit;
      derivedFields.vaporPressureDeficit = true;
    }
  }

  if (!hasNumber(next.absoluteHumidity)) {
    const absoluteHumidity = calculateAbsoluteHumidity(next.temperature, next.humidity);
    if (hasNumber(absoluteHumidity)) {
      next.absoluteHumidity = absoluteHumidity;
      derivedFields.absoluteHumidity = true;
    }
  }

  const directWeatherCode = normalizeWmoWeatherCode(next.weatherCode) ?? iconNameToWeatherCode(next.iconName ?? next.symbolCode);
  if (directWeatherCode !== null) {
    next.weatherCode = directWeatherCode;
  } else {
    const weatherCode = inferWeatherCode(next);
    if (hasNumber(weatherCode)) {
      next.weatherCode = weatherCode;
      derivedFields.weatherCode = true;
    } else {
      next.weatherCode = null;
    }
  }

  return { ...next, derivedFields };
}

function resolveProviderUrl(provider) {
  if (provider.url) return provider.url;
  if (provider.endpoint || provider.model) return 'https://open-meteo.com/en/docs';
  return null;
}

export function publicSource(provider, value, status) {
  const enriched = withDerivedMetrics(value || {});

  return {
    id: provider.id,
    name: provider.name,
    type: provider.type,
    url: resolveProviderUrl(provider),
    attribution: enriched.attribution || provider.attribution,
    weight: provider.weight,
    fieldWeights: provider.fieldWeights,
    status,
    temperature: enriched.temperature,
    apparentTemperature: enriched.apparentTemperature,
    dewPoint: enriched.dewPoint,
    wetBulbTemperature: enriched.wetBulbTemperature,
    precipitation: enriched.precipitation,
    precipitationIntervalMinutes: enriched.precipitationIntervalMinutes ?? null,
    precipitationObservedAt: enriched.precipitationObservedAt ?? null,
    precipitationDistanceKm: enriched.precipitationDistanceKm ?? null,
    observedAt: enriched.observedAt ?? null,
    fetchedAt: enriched.fetchedAt ?? null,
    stationName: enriched.stationName ?? null,
    stationId: enriched.stationId ?? null,
    distanceKm: enriched.distanceKm ?? null,
    elevation: enriched.elevation ?? null,
    stations: enriched.stations ?? [],
    windSpeed: enriched.windSpeed,
    windDirection: enriched.windDirection,
    windGust: enriched.windGust,
    humidity: enriched.humidity,
    pressure: enriched.pressure,
    cloudCover: enriched.cloudCover,
    visibility: enriched.visibility,
    uvIndex: enriched.uvIndex,
    vaporPressureDeficit: enriched.vaporPressureDeficit,
    absoluteHumidity: enriched.absoluteHumidity,
    weatherCode: enriched.weatherCode,
    temperatureSpread: enriched.temperatureSpread,
    precipitationProbability: enriched.precipitationProbability,
    precipitationMin: enriched.precipitationMin,
    precipitationMax: enriched.precipitationMax,
    cloudCoverLow: enriched.cloudCoverLow,
    cloudCoverMedium: enriched.cloudCoverMedium,
    cloudCoverHigh: enriched.cloudCoverHigh,
    fogArea: enriched.fogArea,
    sunrise: enriched.sunrise,
    sunset: enriched.sunset,
    symbolCode: enriched.symbolCode,
    iconName: enriched.iconName,
    tafSummary: enriched.tafSummary || null,
    derivedFields: enriched.derivedFields,
    qualityIssues: [...(enriched.qualityIssues || [])]
  };
}

export function locationInCoverage(provider, location) {
  const coverage = provider.coverage;
  if (!coverage) return true;

  return (
    location.lat >= coverage.latMin &&
    location.lat <= coverage.latMax &&
    location.lon >= coverage.lonMin &&
    location.lon <= coverage.lonMax
  );
}

function fieldWithinLimits(field, value) {
  const limits = FIELD_LIMITS[field];
  if (!limits) return true;
  return value >= limits[0] && value <= limits[1];
}

function hasPrecipitationSignal(source) {
  const precipitation = numberOrNull(source.precipitation);
  const probability = numberOrNull(source.precipitationProbability);
  const weatherCode = numberOrNull(source.weatherCode);

  return (
    (precipitation !== null && precipitation > 0) ||
    (probability !== null && probability >= 60) ||
    (weatherCode !== null && PRECIPITATION_WEATHER_CODES.has(weatherCode))
  );
}

function fieldContradictsSource(source, field, value) {
  if ((field === 'humidity' || field === 'cloudCover') && value <= 2 && hasPrecipitationSignal(source)) return true;
  return false;
}

function addQualityIssue(source, field, reason) {
  const label = FIELD_LABELS[field] || field;
  const issue = reason === 'outlier' ? `${label} mimo shodu` : `${label} mimo rozsah`;
  if (!source.qualityIssues.includes(issue)) source.qualityIssues.push(issue);
}

function numericEntriesForField(sources, field) {
  return sources.flatMap((source) => {
    const value = numberOrNull(source[field]);
    if (value === null) return [];

    if (!fieldWithinLimits(field, value) || fieldContradictsSource(source, field, value)) {
      addQualityIssue(source, field, 'invalid');
      return [];
    }

    return [{ source, value, weight: sourceWeight(source, field) }];
  });
}

function robustEntriesForField(sources, field) {
  const entries = numericEntriesForField(sources, field);
  const { kept, rejected } = partitionOutliers(entries, OUTLIER_TOLERANCE[field]);
  rejected.forEach((entry: any) => addQualityIssue(entry.source, field, 'outlier'));
  return kept;
}

/** Direction of the mean wind vector: a calm model's direction is noise and must not outvote a windy one. */
function windDirectionMean(entries) {
  return weightedCircularMean(entries.map((entry) => ({
    value: entry.value,
    weight: entry.weight * Math.max(numberOrNull(entry.source.windSpeed) ?? 1, 1),
  })));
}

function fieldValue(field, entries) {
  if (field === 'windDirection') return windDirectionMean(entries);
  // The same calculation as in the hourly chart, so the tile and the chart agree about this hour.
  if (field === 'precipitationProbability') return robustAggregate(entries, ROBUST_FIELD.precipitationProbability);
  return robustMean(entries);
}

function isFreshReading(observedAt, now) {
  const ageMinutes = (now - observedAt) / 60000;
  return ageMinutes <= OBSERVATION_MAX_AGE_MINUTES && ageMinutes >= -OBSERVATION_MAX_AHEAD_MINUTES;
}

/** Fresh readings around the place. ČHMÚ and IMGW send several stations at once, every other source one. */
function stationReadings(sources, now) {
  return sources.flatMap((source) => {
    if (source.status !== 'ok' || !OBSERVATION_SOURCE_IDS.has(source.id)) return [];
    const stations = source.stations?.length ? source.stations.map((station) => ({ ...source, ...station })) : [source];
    return stations.flatMap((station) => {
      const distanceKm = numberOrNull(station.distanceKm);
      const observedAt = station.observedAt ? Date.parse(station.observedAt) : NaN;
      if (distanceKm === null || distanceKm > OBSERVATION_MAX_DISTANCE_KM || !isFreshReading(observedAt, now)) return [];
      return [{ station, observedAt: Math.min(observedAt, now) }];
    });
  });
}

function withoutLoneReadings(entries) {
  if (entries.length < MIN_READINGS_TO_COMPARE) return entries;
  return entries.filter((entry) =>
    entries.some((other) => other !== entry && Math.abs(other.departure - entry.departure) <= LONE_READING_GAP),
  );
}

/** Altitude of the place itself, which every Open-Meteo answer carries. */
function placeElevation(settled) {
  for (const result of settled) {
    const elevation = numberOrNull(result?.value?.raw?.elevation);
    if (elevation !== null) return elevation;
  }
  return null;
}

/** How much warmer the models are now than they were at `time`. */
function modelWarmingSince(settled, sources, time, now) {
  const changes = settled.flatMap((result, index) => {
    const data = result?.value?.raw;
    const before = openMeteoTemperatureAt(data, time);
    const after = openMeteoTemperatureAt(data, now);
    return before === null || after === null ? [] : [{ value: after - before, weight: sourceWeight(sources[index]) }];
  });
  return weightedMean(changes) ?? 0;
}

/**
 * Chance of rain right now, on the same scale as the one on the page, which belongs to the whole hour. With that one the
 * sentence changed at the full hour under an unchanged radar picture, in 15 % of the visits with rain over the place.
 */
function rainChanceNow(providers, settled, consensusSources, now) {
  const answers = new Map(providers.map(({ id }, index) => [id, settled[index]?.value?.raw]));
  const entries = numericEntriesForField(consensusSources, 'precipitationProbability').map((entry) => ({
    ...entry,
    value: openMeteoRainChanceAt(answers.get(entry.source.id), now) ?? entry.value,
  }));
  return fieldValue('precipitationProbability', entries);
}

/**
 * Models say what the air should be doing, stations measure what it is doing. The stations around the place show how
 * far off the models are, and that departure moves the value. A reading is compared with the models at its own time
 * and at the altitude of the place: an hour old reading on a sunny morning is 2 °C behind for no fault of the models.
 * Forecast series stay model-only; the merged forecast lets `shift` fade out over its first hours.
 */
function blendObservations(consensus, sources, settled, now) {
  const readings = stationReadings(sources, now);
  const elevation = placeElevation(settled);
  const modelTemperature = numberOrNull(consensus.temperature);
  const blended: Record<string, { value: number; weight: number; shift: number; entries: any[] }> = {};

  for (const field of OBSERVATION_BLEND_FIELDS) {
    const modelValue = numberOrNull(consensus[field]);
    if (modelValue === null) continue;
    const entries = withoutLoneReadings(readings.flatMap(({ station, observedAt }) => {
      const value = numberOrNull(station[field]);
      if (value === null || !fieldWithinLimits(field, value)) return [];
      const height = numberOrNull(station.elevation);
      const climb = height === null || elevation === null ? 0 : height - elevation;
      // Dew point changes too little with altitude and within an hour for either correction to help.
      const correction = field === 'temperature' ? climb * LAPSE_RATE + modelWarmingSince(settled, sources, observedAt, now) : 0;
      const departure = value + correction - modelValue;
      if (Math.abs(departure) > MAX_DEPARTURE) return [];
      const trust = STATION_TRUST[station.id] ?? 1;
      const weight = trust * Math.exp(-stationSeparation(station.distanceKm, climb));
      return [{ source: station, value, departure, weight }];
    }));
    if (!entries.length) continue;

    const stationWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
    const weight = stationWeight / (stationWeight + MODEL_WEIGHT);
    const departure = weightedMean(entries.map((entry) => ({ value: entry.departure, weight: entry.weight })));
    const shift = departure * weight;
    consensus[field] = modelValue + shift;
    blended[field] = { value: modelValue + departure, weight, shift, entries };
  }

  if (blended.temperature && hasNumber(consensus.apparentTemperature)) {
    consensus.apparentTemperature += consensus.temperature - modelTemperature;
  }

  return blended;
}

/**
 * Everything here follows from the final temperature and dew point. Averaging it per source would count one
 * calculation as twenty opinions and leave numbers on screen that contradict each other. Dew point is the base
 * because against ČHMÚ stations it beat averaging humidity directly, on both humidity and dew point.
 */
function deriveHumidityValues(consensus) {
  const humidity = calculateRelativeHumidity(consensus.temperature, consensus.dewPoint);
  if (humidity !== null) consensus.humidity = humidity;
  consensus.wetBulbTemperature = calculateWetBulbTemperature(consensus.temperature, consensus.humidity);
  consensus.vaporPressureDeficit = calculateVaporPressureDeficit(consensus.temperature, consensus.humidity);
  consensus.absoluteHumidity = calculateAbsoluteHumidity(consensus.temperature, consensus.humidity);
}

/**
 * Sunrise and sunset are astronomy, so sources differ only by rounding and by the coordinates they snapped to.
 * Open-Meteo computes them for the exact point we asked about.
 */
function sunTimesSource(sources) {
  const complete = sources.filter((source) => hasNumber(source.sunrise) && hasNumber(source.sunset));
  return complete.find((source) => OPEN_METEO_SOURCE_IDS.has(source.id)) ?? complete[0] ?? null;
}

/** What the page may say about the measurements behind the temperature; null when it comes from models alone. */
function measurementSummary(entries, now) {
  if (!entries?.length) return null;
  return {
    stations: entries.length,
    nearestKm: Math.min(...entries.map((entry) => entry.source.distanceKm)),
    newestAt: new Date(Math.min(now, Math.max(...entries.map((entry) => Date.parse(entry.source.observedAt))))).toISOString(),
  };
}

/** What is measured outranks what the models expected. `buildCurrentRain` only claims what the icon can follow. */
function reconcileWeatherCode(code, currentRain, temperature) {
  if (code === null) return code;
  const expectsPrecipitation = PRECIPITATION_WEATHER_CODES.has(code);
  const freezing = numberOrNull(temperature) !== null && temperature <= 0;

  if (currentRain.state === 'raining' && !expectsPrecipitation) {
    const heavy = (currentRain.observedMm60 ?? 0) >= 2.5;
    if (freezing) return heavy ? 73 : 71;
    return heavy ? 63 : 61;
  }
  if (currentRain.state === 'not-raining' && expectsPrecipitation) return 3;
  return code;
}

/** Without its outdated "now" a source still has its forecast and the sun times. */
function withoutOldNow(value, now) {
  if (value.currentUntil == null || now <= value.currentUntil) return value;
  const { raw, sunrise, sunset, attribution } = value;
  return { raw, sunrise, sunset, attribution, qualityIssues: ['zastaralé aktuální hodnoty'] };
}

/**
 * When the newest data behind the current values were downloaded, or null when nobody knows. The time of the request
 * would make the last copies left in memory look new during an outage.
 */
export function newestDownloadAt(sources): number | null {
  const times = sources
    .filter((source) => source.status === 'ok')
    .map((source) => Date.parse(source.fetchedAt))
    .filter(Number.isFinite);
  return times.length ? Math.max(...times) : null;
}

type Provider = Partial<(typeof PROVIDERS)[number]> & { id: string; name: string };

/** `settled` holds an answer for each of the `enabledProviders`, in their order. */
export function buildResult(
  settled,
  now = Date.now(),
  radar: RadarRain | null = null,
  enabledProviders: Provider[] = PROVIDERS.filter((provider) => provider.enabled),
) {
  let aladin = null;
  const forecastSeries = [];
  const sources = settled.map((result, index) => {
    const provider = enabledProviders[index];
    if (!result || result.value?.providerStatus === 'pending') {
      return {
        id: provider.id,
        name: provider.name,
        type: provider.type,
        url: resolveProviderUrl(provider),
        attribution: provider.attribution,
        weight: provider.weight,
        status: 'pending'
      };
    }

    if (result.status === 'rejected') {
      return {
        id: provider.id,
        name: provider.name,
        type: provider.type,
        url: resolveProviderUrl(provider),
        attribution: provider.attribution,
        status: 'error',
        error: result.reason?.message || 'Request failed.'
      };
    }

    if (result.value?.providerStatus === 'not-applicable') {
      return {
        id: provider.id,
        name: provider.name,
        type: provider.type,
        url: resolveProviderUrl(provider),
        attribution: provider.attribution,
        status: 'not-applicable',
        error: result.value.error
      };
    }

    const value = withDerivedMetrics(withoutOldNow(result.value || {}, now));
    if (provider.id === 'aladin') aladin = value.raw || null;
    const series = extractForecastSeries(provider, value, OBSERVATION_SOURCE_IDS);
    if (series) forecastSeries.push(series);
    const status = Number.isFinite(numberOrNull(value.temperature)) ? 'ok' : 'no-data';
    return publicSource(provider, value, status);
  });

  const okSources = sources.filter((source) => source.status === 'ok');
  const forecastSources = okSources.filter((source) => !OBSERVATION_SOURCE_IDS.has(source.id));
  const consensusSources = forecastSources.length
    ? forecastSources
    : okSources.filter((source) => isFreshReading(Date.parse(source.observedAt), now));
  const includedSourceIds = new Set();
  const entriesByField = new Map();
  const consensus = Object.fromEntries(FIELDS.map((field) => {
    const entries = field === 'windDirection'
      ? numericEntriesForField(consensusSources, field)
      : robustEntriesForField(consensusSources, field);
    entriesByField.set(field, entries);
    entries.forEach((entry) => includedSourceIds.add(entry.source.id));

    return [field, fieldValue(field, entries)];
  }));
  const weatherCodeEntries = consensusSources
    .map((source) => ({ source, value: numberOrNull(source.weatherCode), weight: sourceWeight(source) }))
    .filter((entry) => entry.value !== null);
  weatherCodeEntries.forEach((entry) => includedSourceIds.add(entry.source.id));
  const precipitationGroups = buildPrecipitationGroups(sources);
  const precipitationGroupEntries = Object.values(precipitationGroups as Record<string, { value: number | null }>)
    .filter((group) => group.value !== null)
    .map((group) => ({ value: group.value as number, weight: 1 }));
  consensus.precipitation = weightedMean(precipitationGroupEntries);
  // The rule of the hourly forecast. A plain vote showed drizzle next to a sentence that promised a dry night,
  // because ensembles send a drizzle code for 0.03 mm.
  consensus.weatherCode = consensus.precipitation === null
    ? weatherCodeConsensus(weatherCodeEntries)
    : weatherCodeFor(weatherCodeEntries, consensus.precipitation >= WET_HOUR_MM);
  const divergence = weightedStandardDeviation(entriesByField.get('temperature') || []);
  const blended = forecastSources.length ? blendObservations(consensus, sources, settled, now) : {};
  deriveHumidityValues(consensus);
  const sunSource = sunTimesSource(consensusSources);
  consensus.sunrise = sunSource?.sunrise ?? null;
  consensus.sunset = sunSource?.sunset ?? null;
  const currentRain = buildCurrentRain(sources, now, {
    radar,
    temperature: consensus.temperature,
    expectedCode: consensus.weatherCode,
    chance: rainChanceNow(enabledProviders, settled, consensusSources, now),
  });
  consensus.weatherCode = reconcileWeatherCode(consensus.weatherCode, currentRain, consensus.temperature);
  Object.values(blended).forEach(({ entries }) => {
    entries.forEach((entry) => includedSourceIds.add(entry.source.id));
  });
  const includedSources = sources.map((source) => ({
    ...source,
    included: includedSourceIds.has(source.id)
  }));

  // Per-field inputs that survived outlier filtering (what the consensus value is built from).
  const fieldSources = Object.fromEntries(
    [...entriesByField.entries()].map(([field, entries]) => [field, serializeFieldEntries(entries)]),
  );
  for (const [field, { entries }] of Object.entries(blended)) {
    fieldSources[field] = [...fieldSources[field], ...serializeFieldEntries(entries)];
  }
  // Stations reach humidity through the dew point, so name them under humidity too, with the value they measured.
  const humidityStations = (blended.dewPoint?.entries ?? [])
    .filter((entry) => hasNumber(entry.source.humidity))
    .map((entry) => ({ ...entry, value: entry.source.humidity }));
  fieldSources.humidity = [...fieldSources.humidity, ...serializeFieldEntries(humidityStations)];
  if (sunSource) {
    fieldSources.sunrise = serializeFieldEntries([{ source: sunSource, value: sunSource.sunrise, weight: 1 }]);
    fieldSources.sunset = serializeFieldEntries([{ source: sunSource, value: sunSource.sunset, weight: 1 }]);
  }
  fieldSources.weatherCode = serializeFieldEntries(weatherCodeEntries);
  fieldSources.precipitationGroups = precipitationGroups;

  return {
    consensus,
    // Undefined when only stations answered: the value is measured, but not refined by a measurement.
    temperatureMeasurement: forecastSources.length ? measurementSummary(blended.temperature?.entries, now) : undefined,
    currentRain,
    precipitationGroups,
    sources: includedSources,
    fieldSources,
    observationBlend: Object.fromEntries(
      Object.entries(blended).map(([field, { value, weight, shift, entries }]) => [field, { value, weight, shift, stations: entries.length }]),
    ),
    divergence,
    confidence: confidenceFrom(divergence),
    includedSourceIds: [...includedSourceIds],
    aladin,
    forecastSeries,
    updatedAt: new Date().toISOString()
  };
}

const OPEN_METEO_SOURCE_IDS = new Set([
  'ecmwf_ifs', 'ecmwf_aifs', 'ecmwf_aifs_eps_mean', 'icon_seamless', 'icon_d2', 'aicon', 'icon_eu_eps_mean', 'arome', 'arpege',
  'gfs', 'graphcast', 'gefs025_mean', 'gem', 'gem_geps_mean', 'ecmwf_ifs_eps_mean', 'jma', 'cma',
  'knmi_harmonie', 'dmi_harmonie', 'claef',
]);

/** mm/h, whatever interval the source reports over. */
function precipitationRate(source) {
  const value = numberOrNull(source.precipitation);
  if (value === null || !fieldWithinLimits('precipitation', value)) return null;
  const interval = numberOrNull(source.precipitationIntervalMinutes);
  return interval ? value * (60 / interval) : value;
}

export function buildPrecipitationGroups(sources) {
  const forecastSources = sources.filter((source) => source.status === 'ok' && !OBSERVATION_SOURCE_IDS.has(source.id));
  const groups = [
    ['openMeteo', forecastSources.filter((source) => OPEN_METEO_SOURCE_IDS.has(source.id))],
    ['otherForecast', forecastSources.filter((source) => !OPEN_METEO_SOURCE_IDS.has(source.id))],
  ];
  return Object.fromEntries(groups.map(([id, groupSources]) => {
    const { kept: entries } = partitionOutliers(groupSources.flatMap((source) => {
      const value = precipitationRate(source);
      return value === null ? [] : [{ source, value, weight: sourceWeight(source, 'precipitation') }];
    }), OUTLIER_TOLERANCE.precipitation);
    return [id, {
      value: weightedMean(entries),
      sourceIds: entries.map((entry: any) => entry.source.id),
      sources: serializeFieldEntries(entries),
    }];
  }));
}

/**
 * The radar picture over the place. `raining: false` only means that most of the 3 km around has no rain echo;
 * `partly` says that some of it has, `aloft` that there is echo above the ground only, and `wetAround` that gauges
 * within 25 km caught rain in their last hour.
 */
export type RadarRain = { observedAt: string; raining: boolean; partly?: boolean; aloft?: boolean; wetAround?: boolean };

function rainGaugeReadings(sources, now) {
  return sources.flatMap((source) => {
    if (source.status !== 'ok' || !OBSERVATION_SOURCE_IDS.has(source.id)) return [];
    const value = numberOrNull(source.precipitation);
    const measuredAt = source.precipitationObservedAt ?? source.observedAt;
    const observedAt = measuredAt ? Date.parse(measuredAt) : NaN;
    const ageMinutes = Number.isFinite(observedAt) ? Math.max(0, (now - observedAt) / 60000) : null;
    // ČHMÚ publishes its gauges once an hour, 11 to 71 minutes old. A wet one within 5 km is right in 60 % of
    // cases after 40 minutes and in 54 % after 70.
    const maxAge = source.id === 'chmi' ? 45 : 90;
    const distanceKm = numberOrNull(source.precipitationDistanceKm ?? source.distanceKm);
    if (value === null || ageMinutes === null || ageMinutes > maxAge) return [];
    // Rain is too local for a gauge further away to say anything about this place.
    if (distanceKm !== null && distanceKm > RAIN_GAUGE_MAX_DISTANCE_KM) return [];
    return [{
      sourceId: source.id,
      sourceName: source.name,
      value,
      intervalMinutes: source.precipitationIntervalMinutes ?? null,
      observedAt: measuredAt,
      distanceKm,
      ageMinutes: Math.round(ageMinutes),
      weight: (source.id === 'chmi' ? 1 : 0.6) * Math.exp(-(distanceKm ?? 0) / RAIN_GAUGE_MAX_DISTANCE_KM),
    }];
  });
}

/**
 * A gauge counts in steps of 0.1 mm. One of them in SHMÚ's one-minute sums would be 6 mm/h, while drizzle of 1 mm/h
 * tips it every sixth minute. Such a reading says that it rains, not how much.
 */
function tellsRate({ intervalMinutes }: { intervalMinutes: number | null }) {
  return intervalMinutes === null || intervalMinutes >= SHORTEST_RATE_MINUTES;
}

function isFreshRadar(radar, now) {
  const ageMinutes = (now - Date.parse(radar?.observedAt)) / 60000;
  return ageMinutes <= RADAR_MAX_AGE_MINUTES;
}

/**
 * Whether it rains right now. A dry radar picture beats a wet gauge: it rained in 9 % of such cases over a year and in
 * 30 % in December, and in no more than 40 % where the models expected rain. A wet picture needs a second witness, a
 * wet gauge or the models. Without one it was raining in 47 % of the visits (18-25 December): too often to announce a
 * later start or a dry day, too rarely to claim it. Echo over a smaller part of the surroundings, or only aloft next to wet gauges, is
 * as unsure.
 * Gauges decide only without a picture.
 */
export function buildCurrentRain(
  sources,
  now = Date.now(),
  { radar = null, temperature = null, expectedCode = null, chance = null }: {
    radar?: RadarRain | null;
    temperature?: number | null;
    expectedCode?: number | null;
    /** Chance of rain right now from the models, in %. */
    chance?: number | null;
  } = {},
) {
  const evidence = rainGaugeReadings(sources, now);
  const wet = evidence.filter((entry) => entry.value > 0);
  const dry = evidence.length - wet.length;
  const picture = isFreshRadar(radar, now) ? radar : null;
  const snowPossible = temperature !== null && temperature <= SNOW_POSSIBLE_UP_TO;
  // A single gauge of a personal or foreign network is not enough to contradict dry models.
  const modelsDry = expectedCode !== null && !PRECIPITATION_WEATHER_CODES.has(expectedCode);

  let state = 'unknown';
  if (picture?.raining && (wet.length || picture.wetAround || (chance ?? 0) >= RADAR_ALONE_MIN_CHANCE)) state = 'raining';
  else if (picture?.raining || picture?.partly || (picture?.aloft && picture.wetAround)) state = snowPossible && (chance ?? 0) < SNOW_ECHO_MIN_CHANCE ? 'unknown' : 'maybe-raining';
  else if (picture && !snowPossible) state = 'not-raining';
  else if (wet.length >= 2 || wet.some((entry) => entry.sourceId === 'chmi')) state = 'raining';
  else if (wet.length === 1) state = modelsDry ? 'unknown' : 'probably-raining';
  // Readings from before the storm say nothing about it.
  else if (dry >= 2 && !snowPossible && !(expectedCode >= THUNDERSTORM_FROM_CODE)) state = 'not-raining';

  const amounts = wet.filter(tellsRate).map((entry) => ({
    value: entry.intervalMinutes ? entry.value * (60 / entry.intervalMinutes) : entry.value,
    weight: entry.weight,
  }));
  return {
    state,
    observedMm60: state === 'raining' || state === 'probably-raining' ? weightedMean(amounts) : null,
    evidence,
    updatedAt: picture?.observedAt ?? evidence.map((entry) => entry.observedAt).sort().at(-1) ?? null,
  };
}

function serializeFieldEntries(entries) {
  return entries.map(({ source, value, weight }) => ({
    id: source.stations?.length ? `${source.id}-${source.stationId}` : source.id,
    name: source.stations?.length ? `${NETWORK_NAMES[source.id]} ${source.stationName}` : source.name,
    url: source.url || undefined,
    value,
    weight,
    precipitationIntervalMinutes: source.precipitationIntervalMinutes ?? undefined,
    observedAt: source.observedAt ?? undefined,
    fetchedAt: source.fetchedAt ?? undefined,
    distanceKm: source.distanceKm ?? undefined,
  }));
}

