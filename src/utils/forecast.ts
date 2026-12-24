import { parseOpenMeteoTime } from './weatherMath';

export function firstDailyValue(daily, key) {
  const values = daily?.[key];
  return Array.isArray(values) ? values[0] : null;
}

/** Value of the hour we are in. Every hour starts at its time. */
export function currentHourlyValue(hourly, key, utcOffsetSeconds) {
  const times = hourly?.time;
  const values = hourly?.[key];
  if (!Array.isArray(times) || !Array.isArray(values)) return null;

  const hoursAgo = (time) => (Date.now() - parseOpenMeteoTime(time, utcOffsetSeconds).getTime()) / 3_600_000;
  const index = times.findIndex((time) => hoursAgo(time) >= 0 && hoursAgo(time) < 1);
  return values[index] ?? null;
}

export function firstAvailable(source, keys) {
  for (const key of keys) {
    const value = source?.[key];
    if (value !== null && value !== undefined) return value;
  }
  return null;
}
