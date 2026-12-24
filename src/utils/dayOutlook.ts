import type { ForecastDay, HourlyPoint } from './hourlyForecast';
import { hourOfDay } from './formatters';
import { hourWeatherCode, isWetHour, upcomingHours } from './rainOutlook';
import { weatherCodeConsensus } from './robustAggregate';

/** Rain spread over more of the day than this is not tied to one part of it. */
const MAX_WET_HOURS_FOR_PART = 8;

export type DayOutlook = {
  /** Part of the day is over, so everything here describes only what is left of it. */
  partial: boolean;
  tempMin: number | null;
  tempMax: number | null;
  probability: number | null;
  /** Expected millimetres; null when no hour is wet and the sum would only be traces from averaging. */
  amount: number | null;
  weatherCode: number | null;
  /** "v noci", "odpoledne"…; null without rain or when it lasts most of the day. */
  rainPart: string | null;
};

function extremes(values: Array<number | null>) {
  const known = values.filter((value): value is number => value != null);
  return known.length ? { min: Math.min(...known), max: Math.max(...known) } : { min: null, max: null };
}

export function temperatureRange(hours: HourlyPoint[]) {
  return extremes(hours.map((hour) => hour.temperature));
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
 * ones that are not over yet, so the row can never disagree with the hourly strip above it.
 */
export function dayOutlook(day: ForecastDay, now: number, timeZone: string): DayOutlook {
  const ahead = upcomingHours(day.hours, now, day.hours.length);
  const { min, max } = temperatureRange(ahead);
  const wet = ahead.filter(isWetHour);
  const wettest = wet.reduce<HourlyPoint | null>((best, hour) => (best && best.precipMm! >= hour.precipMm! ? best : hour), null);
  const codes = ahead.flatMap((hour) => {
    const value = hourWeatherCode(hour);
    return value == null ? [] : [{ value, weight: 1 }];
  });

  return {
    partial: ahead.length < day.hours.length,
    tempMin: min ?? day.tempMin,
    tempMax: max ?? day.tempMax,
    probability: extremes(ahead.map((hour) => hour.precipProb)).max,
    amount: wet.length ? sumMm(ahead) : null,
    weatherCode: wettest ? hourWeatherCode(wettest) : (weatherCodeConsensus(codes) ?? day.weatherCode),
    rainPart: wettest && wet.length <= MAX_WET_HOURS_FOR_PART ? partOfDay(hourOfDay(wettest.time, timeZone)) : null,
  };
}

/** Rain of the whole day and how much of it belongs to hours that are already over. Forecast, not measured. */
export function dayRainTotal(day: ForecastDay | undefined, now: number) {
  if (!day || day.precipSum == null) return null;
  const ahead = sumMm(upcomingHours(day.hours, now, day.hours.length));
  return { total: day.precipSum, past: Math.max(0, day.precipSum - ahead) };
}
