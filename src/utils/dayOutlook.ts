import type { ForecastDay, HourlyPoint } from './hourlyForecast';
import { MIN_SHOWN_MM, type Fallen } from './fallenRain';
import { hourOfDay } from './formatters';
import { dayWeatherCode } from './hourlyForecast';
import { hasWetAmount, hourWeatherCode, isWetCode, isWetHour, upcomingHours } from './rainOutlook';
import { weatherCodeConsensus } from './robustAggregate';

const HOUR_MS = 60 * 60 * 1000;
/** Rain spread over more of the day than this is not tied to one part of it. */
const MAX_WET_HOURS_FOR_PART = 8;
const MM_WORTH_A_WORD = 1;
const SNOW_BELOW_C = 1.5;
/**
 * Closer than this the number is good enough to plan with. From 3 °C on the range stood on 94 % of the last rows of a
 * year and said nothing about the week. One limit for all rows, because with a lower one for the nearer days a later
 * day that is less certain had no mark in 34 % of weeks and looked safer.
 */
const NOTABLE_ERROR = 4;

export type DayOutlook = {
  /** Part of the day is over, so everything here describes only what is left of it. */
  partial: boolean;
  tempMin: number | null;
  tempMax: number | null;
  /** Whole degrees by which the maximum may be off, where that is worth knowing. */
  tempMaxError: number | null;
  probability: number | null;
  /** Expected millimetres; null only when the opened day has none to show either. */
  amount: number | null;
  /** Rain as soon as 1 mm falls while people are up: over a year that rule was right about most rainy days. */
  weatherCode: number | null;
  /** What falls in a few hours of a day whose icon stays dry, for the words next to it. */
  briefRainCode: number | null;
  /** "v noci", "odpoledne"…; null without rain or when it lasts most of the day. */
  rainPart: string | null;
};

function extremes(values: Array<number | null>) {
  const known = values.filter((value): value is number => value != null);
  return known.length ? { min: Math.min(...known), max: Math.max(...known) } : { min: null, max: null };
}

/**
 * Lowest and highest temperature within some hours of a day. The day knows its extremes better than the full
 * hours do, because the real ones fall in between, so it has the word as long as its warmest or coldest hour
 * is among them.
 */
function rangeWithin(day: ForecastDay, hours: HourlyPoint[]) {
  const whole = extremes(day.hours.map((hour) => hour.temperature));
  const part = extremes(hours.map((hour) => hour.temperature));
  return {
    min: part.min === whole.min ? day.tempMin : part.min,
    max: part.max === whole.max ? day.tempMax : part.max,
  };
}

/** Local hours when people are out. A front leaves its warm or cold air at midnight, and nobody means that by the day. */
const DAYTIME = { from: 8, to: 20 };

export function isDaytime(localHour: number) {
  return localHour >= DAYTIME.from && localHour < DAYTIME.to;
}

export function daytimeHours(day: ForecastDay, timeZone: string) {
  return day.hours.filter(({ time }) => isDaytime(hourOfDay(time, timeZone)));
}

export function daytimeMaximum(day: ForecastDay, timeZone: string) {
  const hours = daytimeHours(day, timeZone);
  return hours.length ? rangeWithin(day, hours).max : null;
}

/** The same rule for a stretch of hours that crosses midnight. */
export function temperatureRange(days: ForecastDay[], hours: HourlyPoint[]) {
  const ranges = days.flatMap((day) => {
    const within = hours.filter((hour) => hour.dayKey === day.key);
    return within.length ? [rangeWithin(day, within)] : [];
  });
  return { min: extremes(ranges.map((range) => range.min)).min, max: extremes(ranges.map((range) => range.max)).max };
}

function sumMm(hours: HourlyPoint[]) {
  return hours.reduce((sum, hour) => sum + (hour.precipMm ?? 0), 0);
}

function partOfDay(hour: number) {
  if (hour < 5) return 'v noci';
  if (hour < 9) return 'ráno';
  if (hour < 12) return 'dopoledne';
  if (hour < 18) return 'odpoledne';
  return 'večer';
}

/**
 * One day of the week list. Temperatures, probability, amount and icon all come from the same hours, the
 * ones that are not over yet.
 */
export function dayOutlook(day: ForecastDay, now: number, timeZone: string): DayOutlook {
  const ahead = upcomingHours(day.hours, now, day.hours.length);
  const { min, max } = rangeWithin(day, ahead);
  const codeOf = (hour: HourlyPoint) => hourWeatherCode(hour, hasWetAmount(hour));
  const ruleCode = dayWeatherCode(ahead.map((hour) => ({ ...hour, weatherCode: codeOf(hour) })), timeZone) ?? day.weatherCode;
  // The rule decides whether the day is wet. What falls is decided by the millimetres, or a night with 8 mm of rain
  // and a few hours of drizzle after it would be called drizzle.
  const rainCode = weatherCodeConsensus(ahead.filter(hasWetAmount).map((hour) => ({ value: codeOf(hour)!, weight: hour.precipMm! })));
  const weatherCode = isWetCode(ruleCode) ? (rainCode ?? ruleCode) : ruleCode;
  const amount = sumMm(ahead);
  // From a millimetre on the row shows an amount that needs a word, however unlikely each of its hours is.
  const wet = ahead.filter(amount >= MM_WORTH_A_WORD ? hasWetAmount : isWetHour);
  const wettest = wet.reduce<HourlyPoint | null>((best, hour) => (best && best.precipMm! >= hour.precipMm! ? best : hour), null);
  const partial = ahead.length < day.hours.length;
  const error = Math.round(day.tempMaxError ?? 0);
  const rainPart = wettest && wet.length <= MAX_WET_HOURS_FOR_PART ? partOfDay(hourOfDay(wettest.time, timeZone)) : null;

  return {
    partial,
    tempMin: min ?? day.tempMin,
    tempMax: max ?? day.tempMax,
    tempMaxError: !partial && error >= NOTABLE_ERROR ? error : null,
    probability: extremes(ahead.map((hour) => hour.precipProb)).max,
    amount: amount >= MIN_SHOWN_MM ? amount : null,
    weatherCode,
    briefRainCode: rainPart && !isWetCode(weatherCode) ? hourWeatherCode(wettest!, true) : null,
    rainPart,
  };
}

export type DayRain = {
  total: number;
  /** Of the hours that are already over, measured or not. */
  past: number;
  /** The part of `past` that is no forecast. */
  measured: (Fallen & { mayBeSnow: boolean }) | null;
};

/** Rain of the whole day and how much of it is already over. */
export function dayRainTotal(day: ForecastDay | undefined, now: number): DayRain | null {
  if (!day || day.precipSum == null) return null;
  const ahead = sumMm(upcomingHours(day.hours, now, day.hours.length));
  const measured = day.hours.filter((hour) => hour.isMeasured);
  const mayBeSnow = measured.some((hour) => hour.precipMm! > 0 && hour.temperature != null && hour.temperature < SNOW_BELOW_C);
  return {
    total: day.precipSum,
    past: Math.max(0, day.precipSum - ahead),
    measured: measured.length ? { mm: sumMm(measured), until: measured.at(-1)!.time.getTime() + HOUR_MS, mayBeSnow } : null,
  };
}
