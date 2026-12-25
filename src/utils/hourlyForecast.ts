import { FORECAST_DAYS } from './forecastSeries';
import {
  ALADIN_RAIN_LAG_HOURS,
  aladinIconAt,
  aladinIconToWeatherCode,
  metersPerSecondToKmh,
  parseOpenMeteoTime,
  parsePragueTime,
} from './weatherMath';
import {
  ROBUST_FIELD,
  isWetWeatherCode,
  robustAggregate,
  robustAggregateDetails,
  weatherCodeConsensus,
  weatherCodeOfHour,
  type AggregateExclusionReason,
  type WeightedValue,
} from './robustAggregate';

export const DEFAULT_TIME_ZONE = 'Europe/Prague';
const MS_PER_HOUR = 60 * 60 * 1000;
// Building an Intl formatter is slow.
const formatters = new Map<string, Intl.DateTimeFormat>();

export type HourlyPoint = {
  key: string;
  dayKey: string;
  /** Start of the hour. Temperature and wind are read at it, rain falls between it and the next one. */
  time: Date;
  temperature: number | null;
  precipMm: number | null;
  precipProb: number | null;
  windSpeed: number | null;
  windDirection: number | null;
  weatherCode: number | null;
  /** Set where radar and models decided together, step by step; elsewhere the amount and the chance decide. */
  rain?: 'dry' | 'unsure' | 'wet';
  /** The hour is over and `precipMm` is what fell in it. */
  isMeasured?: true;
  sources: string[];
  calculations: () => HourlyCalculations;
};

export type HourlyCalculationInput = {
  source: string;
  value: number;
  weight: number;
  included: boolean;
  exclusionReason?: AggregateExclusionReason;
};

export type HourlyCalculation = {
  method: 'robust-mean' | 'weighted-mean' | 'circular-mean';
  result: number | null;
  /** Part of `result` that comes from what stations measure right now, not from the inputs. */
  observedShift?: number;
  /** `result` was corrected by the radar, the inputs are the models alone. */
  withRadar?: boolean;
  /** `result` was measured, the inputs are what the models expected. */
  isMeasured?: true;
  /** The result is for this moment, the inputs are for the start of the hour. */
  isCurrent?: boolean;
  inputs: HourlyCalculationInput[];
};

export type HourlyCalculations = {
  temperature: HourlyCalculation;
  precipMm: HourlyCalculation;
  precipProb: HourlyCalculation;
  windSpeed: HourlyCalculation;
  windDirection: HourlyCalculation;
};

export type ForecastDay = {
  key: string;
  date: Date;
  tempMin: number | null;
  tempMax: number | null;
  /** The maximum is this close in four cases out of five, in °C. Missing where nothing is known about it. */
  tempMaxError?: number | null;
  precipSum: number | null;
  weatherCode: number | null;
  hours: HourlyPoint[];
};

type ForecastSeries = {
  id: string;
  name?: string;
  weight: number;
  /** Fields where a measurement gave this source another weight than `weight`. */
  fieldWeights?: Partial<Record<'temperature' | 'precipitation' | 'precipitationProbability', number>>;
  kind: string;
  data: any;
};

/** The current temperature, when it was valid, and how far stations moved it away from the models. */
export type CurrentTemperature = { temperature?: number | null; shift: number; at: string | number | Date };

type WeightedSourceValue = { value: number; weight: number; source: string };

function finite(value: unknown): number | null {
  // Number(null) is 0. Models past the end of their range send null, which would count as 0 °C and no rain.
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function hourFormatter(timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The same few hundred hours are asked about with every render, and formatting one is slow. */
const fullHourKeys = new Map<string, string>();
const MAX_FULL_HOUR_KEYS = 5000;

/** `YYYY-MM-DDTHH` on the wall clock of the given zone. */
function hourKey(date: Date, timeZone: string) {
  const isFullHour = date.getTime() % (60 * 60 * 1000) === 0;
  const id = `${timeZone}|${date.getTime()}`;
  const known = isFullHour ? fullHourKeys.get(id) : undefined;
  if (known) return known;

  const key = formatHourKey(date, timeZone);
  if (isFullHour) {
    if (fullHourKeys.size >= MAX_FULL_HOUR_KEYS) fullHourKeys.clear();
    fullHourKeys.set(id, key);
  }
  return key;
}

function formatHourKey(date: Date, timeZone: string) {
  const parts = hourFormatter(timeZone).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}`;
}

export function dayKey(date: Date, timeZone: string) {
  return hourKey(date, timeZone).slice(0, 10);
}

export function pragueDayKey(date: Date) {
  return dayKey(date, DEFAULT_TIME_ZONE);
}

export function pragueHourKey(date: Date) {
  return hourKey(date, DEFAULT_TIME_ZONE);
}

type MutableHour = {
  time: Date;
  temps: WeightedSourceValue[];
  precips: WeightedSourceValue[];
  precipProbs: WeightedSourceValue[];
  winds: WeightedSourceValue[];
  dirs: WeightedSourceValue[];
  codes: WeightedSourceValue[];
  sources: Set<string>;
};

/** Keyed by absolute hour: on the wall clock the hour repeated in autumn would merge two different hours. */
type HourMap = Map<number, MutableHour>;

function ensureHour(map: HourMap, time: Date) {
  const key = Math.floor(time.getTime() / MS_PER_HOUR);
  let row = map.get(key);
  if (!row) {
    row = {
      time,
      temps: [],
      precips: [],
      precipProbs: [],
      winds: [],
      dirs: [],
      codes: [],
      sources: new Set(),
    };
    map.set(key, row);
  }
  return row;
}

function pushMetric(
  list: WeightedSourceValue[],
  value: number | null,
  weight: number,
  source: string
) {
  if (value == null || !Number.isFinite(value)) return;
  list.push({ value, weight, source });
}

function robustCalculation(
  entries: WeightedSourceValue[],
  options: Parameters<typeof robustAggregateDetails>[1],
): HourlyCalculation {
  const details = robustAggregateDetails(entries, options);
  const kept = new Set(details.kept);
  const rejected = new Map(details.rejected.map(({ entry, reason }) => [entry, reason]));

  return {
    method: options.circular ? 'circular-mean' : options.mean ? 'weighted-mean' : 'robust-mean',
    result: details.value,
    inputs: entries.map((entry) => ({
      ...entry,
      included: kept.has(entry),
      ...(rejected.has(entry) ? { exclusionReason: rejected.get(entry) } : {}),
    })),
  };
}

/** Open-Meteo-shaped hourly block (UI weather API or model raw). */
export function ingestOpenMeteoHourly(
  map: HourMap,
  hourly: any,
  sourceId = 'openmeteo',
  weight = 1,
  utcOffsetSeconds?: number,
  fieldWeights: ForecastSeries['fieldWeights'] = {},
) {
  if (!hourly?.time?.length) return;
  for (let i = 0; i < hourly.time.length; i += 1) {
    const time = parseOpenMeteoTime(hourly.time[i], utcOffsetSeconds);
    if (Number.isNaN(time.getTime())) continue;
    const row = ensureHour(map, time);
    row.sources.add(sourceId);
    pushMetric(row.temps, finite(hourly.temperature_2m?.[i]), fieldWeights.temperature ?? weight, sourceId);
    pushMetric(row.precips, finite(hourly.precipitation?.[i]), fieldWeights.precipitation ?? weight, sourceId);
    pushMetric(
      row.precipProbs,
      finite(hourly.precipitation_probability?.[i]),
      fieldWeights.precipitationProbability ?? weight,
      sourceId,
    );
    pushMetric(row.winds, finite(hourly.wind_speed_10m?.[i] ?? hourly.windspeed_10m?.[i]), weight, sourceId);
    pushMetric(row.dirs, finite(hourly.wind_direction_10m?.[i] ?? hourly.winddirection_10m?.[i]), weight, sourceId);
    const code = finite(hourly.weather_code?.[i] ?? hourly.weathercode?.[i]);
    if (code != null) row.codes.push({ value: code, weight, source: sourceId });
  }
}

/** Aladin slim/raw parameterValues series. */
export function ingestAladinHourly(map: HourMap, aladin: any, weight = 5, sourceId = 'aladin') {
  const values = aladin?.parameterValues;
  const startRaw = aladin?.forecastTimeIso;
  if (!values || !startRaw) return;

  const start = parsePragueTime(startRaw);
  if (Number.isNaN(start.getTime())) return;

  const precip = values.PRECIPITATION_TOTAL || [];
  const temp = values.TEMPERATURE || [];
  const wind = values.WIND_SPEED || [];
  const dir = values.WIND_DIRECTION || [];
  const icons = Array.isArray(aladin.weatherIconNames) ? aladin.weatherIconNames : [];
  const length = Math.max(
    precip.length,
    temp.length,
    wind.length,
    Number(aladin.forecastLength) || 0,
  );

  for (let i = 0; i < length; i += 1) {
    const time = new Date(start.getTime() + i * 60 * 60 * 1000);
    const row = ensureHour(map, time);
    row.sources.add(sourceId);
    pushMetric(row.temps, finite(temp[i]), weight, sourceId);
    // Dry hours often come as -0.0002 mm. Dropped as invalid, they left Aladin voting only when it rains.
    const rain = finite(precip[i + ALADIN_RAIN_LAG_HOURS]);
    pushMetric(row.precips, rain === null ? null : Math.max(0, rain), weight, sourceId);
    pushMetric(row.winds, metersPerSecondToKmh(wind[i]), weight, sourceId);
    pushMetric(row.dirs, finite(dir[i]), weight, sourceId);
    const code = weatherCodeOfHour(
      aladinIconToWeatherCode(aladinIconAt(icons, i)),
      aladinIconToWeatherCode(aladinIconAt(icons, i + ALADIN_RAIN_LAG_HOURS)),
    );
    if (code != null) row.codes.push({ value: code, weight, source: sourceId });
  }
}

/** Yr.no slim steps or full timeseries. */
export function ingestYrHourly(map: HourMap, yr: any, weight = 3, sourceId = 'yr') {
  if (Array.isArray(yr?.steps)) {
    for (const step of yr.steps) {
      const time = new Date(step.time);
      if (Number.isNaN(time.getTime())) continue;
      const row = ensureHour(map, time);
      row.sources.add(sourceId);
      pushMetric(row.temps, finite(step.temperature), weight, sourceId);
      pushMetric(row.precips, finite(step.precipitation), weight, sourceId);
      pushMetric(row.precipProbs, finite(step.precipitationProbability), weight, sourceId);
      pushMetric(row.winds, metersPerSecondToKmh(step.windSpeed), weight, sourceId);
      pushMetric(row.dirs, finite(step.windDirection), weight, sourceId);
      const code = finite(step.weatherCode);
      if (code != null) row.codes.push({ value: code, weight, source: sourceId });
    }
    return;
  }

  const series = yr?.properties?.timeseries;
  if (!Array.isArray(series)) return;

  for (const step of series) {
    const time = new Date(step?.time);
    if (Number.isNaN(time.getTime())) continue;
    const instant = step?.data?.instant?.details || {};
    const next1 = step?.data?.next_1_hours;
    if (!next1) continue;

    const row = ensureHour(map, time);
    row.sources.add(sourceId);
    pushMetric(row.temps, finite(instant.air_temperature), weight, sourceId);
    pushMetric(row.precips, finite(next1.details?.precipitation_amount), weight, sourceId);
    pushMetric(row.precipProbs, finite(next1.details?.probability_of_precipitation), weight, sourceId);
    pushMetric(row.winds, metersPerSecondToKmh(instant.wind_speed), weight, sourceId);
    pushMetric(row.dirs, finite(instant.wind_from_direction), weight, sourceId);
  }
}

/** wttr.in / generic steps (already in km/h). */
export function ingestWttrHourly(map: HourMap, wttr: any, weight = 1, sourceId = 'wttr') {
  const steps = wttr?.steps;
  if (!Array.isArray(steps)) return;

  for (const step of steps) {
    const time = parsePragueTime(step.time);
    if (Number.isNaN(time.getTime())) continue;
    const row = ensureHour(map, time);
    row.sources.add(sourceId);
    pushMetric(row.temps, finite(step.temperature), weight, sourceId);
    pushMetric(row.precips, finite(step.precipitation), weight, sourceId);
    pushMetric(row.precipProbs, finite(step.precipitationProbability), weight, sourceId);
    pushMetric(row.winds, finite(step.windSpeed), weight, sourceId);
    pushMetric(row.dirs, finite(step.windDirection), weight, sourceId);
    const code = finite(step.weatherCode);
    if (code != null) row.codes.push({ value: code, weight, source: sourceId });
  }
}

function ingestSeries(map: HourMap, series: ForecastSeries) {
  const weight = series.weight > 0 ? series.weight : 1;
  if (series.kind === 'aladin') {
    ingestAladinHourly(map, series.data, weight, series.id);
    return;
  }
  if (series.kind === 'yr') {
    ingestYrHourly(map, series.data, weight, series.id);
    return;
  }
  if (
    series.kind === 'wttr' ||
    series.kind === 'weathercom' ||
    series.kind === 'openweathermap' ||
    series.kind === 'steps'
  ) {
    ingestWttrHourly(map, series.data, weight, series.id);
    return;
  }
  if (series.kind === 'openmeteo') {
    ingestOpenMeteoHourly(map, series.data, series.id, weight, series.data?.utc_offset_seconds, series.fieldWeights);
  }
}

/** A calm model's direction is noise; weight directions by that model's own wind speed. */
function speedWeightedDirections(row: MutableHour) {
  const speedBySource = new Map(row.winds.map((wind) => [wind.source, wind.value]));
  return row.dirs.map((dir) => ({
    ...dir,
    weight: dir.weight * Math.max(speedBySource.get(dir.source) ?? 1, 1),
  }));
}

// What the models get wrong now they mostly still get wrong in an hour, and hardly at all in six.
const OBSERVATION_FADE_HOURS = 3;
const OBSERVATION_REACH_HOURS = 12;

function hoursFrom(moment: CurrentTemperature['at'], time: Date) {
  return (time.getTime() - new Date(moment).getTime()) / MS_PER_HOUR;
}

function observedShiftAt(time: Date, now?: CurrentTemperature) {
  if (!now) return 0;
  const hoursAhead = hoursFrom(now.at, time);
  if (!(hoursAhead > -1 && hoursAhead <= OBSERVATION_REACH_HOURS)) return 0;
  return now.shift * Math.exp(-Math.max(0, hoursAhead) / OBSERVATION_FADE_HOURS);
}

/**
 * The hour in progress carries the temperature the page shows as current. Its own start may be an hour old, and
 * next to the current number it would look like a contradiction. Hours that are over stay as the models had them.
 */
function currentIn(row: MutableHour, now?: CurrentTemperature) {
  if (!now || now.temperature == null) return null;
  const hoursAhead = hoursFrom(now.at, row.time);
  return hoursAhead > -1 && hoursAhead <= 0 ? now.temperature : null;
}

function temperatureCalculation(row: MutableHour, now?: CurrentTemperature): HourlyCalculation {
  const calculation = robustCalculation(row.temps, ROBUST_FIELD.temperature);
  if (calculation.result === null) return calculation;
  const observedShift = observedShiftAt(row.time, now);
  const current = currentIn(row, now);
  return {
    ...calculation,
    result: current ?? calculation.result + observedShift,
    ...(observedShift && { observedShift }),
    ...(current !== null && { isCurrent: true }),
  };
}

function hourCalculations(row: MutableHour, now?: CurrentTemperature): HourlyCalculations {
  return {
    temperature: temperatureCalculation(row, now),
    precipMm: robustCalculation(row.precips, ROBUST_FIELD.precipitation),
    precipProb: robustCalculation(row.precipProbs, ROBUST_FIELD.precipitationProbability),
    windSpeed: robustCalculation(row.winds, ROBUST_FIELD.windSpeed),
    windDirection: robustCalculation(speedWeightedDirections(row), {
      ...ROBUST_FIELD.windDirection,
      circular: true,
    }),
  };
}

/**
 * Averaged over models, 0.2 mm in an hour is as common as a gauge that registers anything at all. Below it lie the
 * traces that some model always leaves behind.
 */
export const WET_HOUR_MM = 0.2;
// The usual definition of a rainy day, counted while people are up.
const WET_DAY_MM = 1;
const DAYTIME = { from: 6, to: 22 };
const OVERCAST = 3;

/**
 * Sources vote on what kind of weather it is, but not on whether it rains: ensemble means and ECMWF AIFS send
 * a drizzle code for a few hundredths of a millimetre, most hours of the week. The rain amount decides that.
 * In a dry hour such a source still says overcast; without its vote the few clear ones would win.
 */
export function weatherCodeFor(codes: WeightedValue[], isWet: boolean): number | null {
  if (!isWet) {
    return weatherCodeConsensus(codes.map((code) => (isWetWeatherCode(code.value) ? { ...code, value: OVERCAST } : code)));
  }
  const wet = codes.filter((code) => isWetWeatherCode(code.value));
  return weatherCodeConsensus(wet.length ? wet : codes);
}

/**
 * The most common hour misses most rainy days, because even those are mostly dry. Takes a whole day or what is
 * left of it.
 */
export function dayWeatherCode(hours: HourlyPoint[], timeZone: string) {
  const daytime = hours.filter(({ time }) => {
    const localHour = Number(hourKey(time, timeZone).slice(11));
    return localHour >= DAYTIME.from && localHour < DAYTIME.to;
  });
  const shown = daytime.length ? daytime : hours;
  const rain = shown.reduce((sum, hour) => sum + (hour.precipMm ?? 0), 0);
  const codes = shown.flatMap((hour) => (hour.weatherCode === null ? [] : [{ value: hour.weatherCode, weight: 1 }]));
  return weatherCodeFor(codes, rain >= WET_DAY_MM);
}

function finalizeHour(row: MutableHour, timeZone: string, now?: CurrentTemperature): HourlyPoint {
  const modelTemperature = robustAggregate(row.temps, ROBUST_FIELD.temperature);
  const precipMm = robustAggregate(row.precips, ROBUST_FIELD.precipitation);
  return {
    key: row.time.toISOString(),
    dayKey: dayKey(row.time, timeZone),
    time: row.time,
    temperature: modelTemperature === null ? null : (currentIn(row, now) ?? modelTemperature + observedShiftAt(row.time, now)),
    precipMm,
    precipProb: robustAggregate(row.precipProbs, ROBUST_FIELD.precipitationProbability),
    windSpeed: robustAggregate(row.winds, ROBUST_FIELD.windSpeed),
    windDirection: robustAggregate(speedWeightedDirections(row), {
      ...ROBUST_FIELD.windDirection,
      circular: true,
    }),
    weatherCode: precipMm === null ? weatherCodeConsensus(row.codes) : weatherCodeFor(row.codes, precipMm >= WET_HOUR_MM),
    sources: [...row.sources],
    // Built on request: most visitors never open the calculation view.
    calculations: () => hourCalculations(row, now),
  };
}

function finalizeHours(map: HourMap, timeZone = DEFAULT_TIME_ZONE, now?: CurrentTemperature): HourlyPoint[] {
  return [...map.values()]
    .map((row) => finalizeHour(row, timeZone, now))
    .sort((a, b) => a.time.getTime() - b.time.getTime());
}

/**
 * Share of the day's range to add at each end. The real extremes fall between full hours, and averaging models
 * that peak at different times flattens the curve, so the hourly maximum alone came out about 0.9 °C too low
 * and the minimum about 1 °C too high. Clear days miss more than overcast ones, hence a share and not degrees.
 */
export const DAILY_EXTREME_MARGIN = 0.08;

function buildDaysFromHours(hours: HourlyPoint[], timeZone: string, daily?: any): ForecastDay[] {
  const byDay = new Map<string, HourlyPoint[]>();
  for (const hour of hours) {
    const list = byDay.get(hour.dayKey) || [];
    list.push(hour);
    byDay.set(hour.dayKey, list);
  }

  const dailyByKey = new Map<
    string,
    { tempMin: number | null; tempMax: number | null; precipSum: number | null; weatherCode: number | null }
  >();
  if (daily?.time?.length) {
    for (let i = 0; i < daily.time.length; i += 1) {
      dailyByKey.set(String(daily.time[i]).slice(0, 10), {
        tempMin: finite(daily.temperature_2m_min?.[i]),
        tempMax: finite(daily.temperature_2m_max?.[i]),
        precipSum: finite(daily.precipitation_sum?.[i]),
        weatherCode: finite(daily.weathercode?.[i] ?? daily.weather_code?.[i]),
      });
    }
  }

  return [...byDay.keys()].sort().map((key) => {
    const dayHours = byDay.get(key) || []
    const temps = dayHours.map((hour) => hour.temperature).filter((value): value is number => value != null)
    const precips = dayHours.map((hour) => hour.precipMm).filter((value): value is number => value != null)
    const fromDaily = dailyByKey.get(key)
    const noon = dayHours[Math.floor(dayHours.length / 2)] || dayHours[0]

    // Prefer extremes / codes from the same hourly series the chart plots —
    // Open-Meteo daily often disagrees with the multi-source hourly consensus.
    const hourlyMin = temps.length ? Math.min(...temps) : null
    const hourlyMax = temps.length ? Math.max(...temps) : null
    const margin = temps.length ? (hourlyMax - hourlyMin) * DAILY_EXTREME_MARGIN : 0
    const hourlyPrecip = precips.length ? precips.reduce((sum, value) => sum + value, 0) : null
    const dayCode = dayWeatherCode(dayHours, timeZone)

    return {
      key,
      date: noon.time,
      tempMin: hourlyMin === null ? (fromDaily?.tempMin ?? null) : hourlyMin - margin,
      tempMax: hourlyMax === null ? (fromDaily?.tempMax ?? null) : hourlyMax + margin,
      precipSum: hourlyPrecip ?? fromDaily?.precipSum ?? null,
      weatherCode: dayCode ?? noon?.weatherCode ?? fromDaily?.weatherCode ?? null,
      hours: dayHours,
    }
  })
}

/**
 * Merge every available forecast series (Open-Meteo models, Aladin, Yr, wttr, …)
 * with optional UI `/api/weather` hourly as an extra Open-Meteo baseline.
 */
export function buildMergedForecastDays({
  hourly,
  daily,
  forecastSeries = [],
  utcOffsetSeconds,
  timeZone = DEFAULT_TIME_ZONE,
  current,
}: {
  hourly?: any;
  daily?: any;
  forecastSeries?: ForecastSeries[];
  /** Offset the `hourly` block was stamped with. */
  utcOffsetSeconds?: number;
  /** Zone whose midnight splits the days. */
  timeZone?: string;
  current?: CurrentTemperature;
}): { days: ForecastDay[]; sourcesUsed: string[]; sourceNames: Record<string, string> } {
  const map: HourMap = new Map();
  const sourceNames: Record<string, string> = { openmeteo: 'Open-Meteo' };

  // Baseline multi-day weather API (includes POP) — lower weight than named models.
  if (hourly?.time?.length) {
    ingestOpenMeteoHourly(map, hourly, 'openmeteo', 1.5, utcOffsetSeconds);
  }

  for (const series of forecastSeries) {
    if (!series?.id || !series?.data) continue;
    if (series.name) sourceNames[series.id] = series.name;
    ingestSeries(map, series);
  }

  const hours = finalizeHours(map, timeZone, current);
  const days = buildDaysFromHours(hours, timeZone, daily);
  const sourcesUsed = [...new Set(hours.flatMap((hour) => hour.sources))];

  return { days, sourcesUsed, sourceNames };
}

/**
 * The seven days the page shows. Model runs start in the past, so from midnight until the morning run the series
 * still open with yesterday evening, which must not be presented as today. They also end at midnight in Prague by
 * today's clock, which leaves a few hours of an eighth day east of Prague and in the week before summer time.
 */
export function daysFromToday(days: ForecastDay[], timeZone = DEFAULT_TIME_ZONE, now = Date.now()) {
  const today = dayKey(new Date(now), timeZone);
  return days.filter((day) => day.key >= today).slice(0, FORECAST_DAYS);
}
