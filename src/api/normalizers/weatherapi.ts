import {
  iconNameToWeatherCode,
  kilometersToMeters,
  numberOrNull,
  toLocalDayMinutes,
  weatherApiCodeToWeatherCode,
} from '../../utils/weatherMath.ts';
import { currentUntil } from './currentUntil.ts';

/** By epoch: the `time` text is local to the place and carries no zone. */
function currentHour(hours, now) {
  if (!Array.isArray(hours)) return null;
  return hours.filter((hour) => hour.time_epoch * 1000 <= now).at(-1) ?? hours[0] ?? null;
}

/** Rain and snow come as two chances, and the one that does not apply is 0, not missing. */
function precipitationChance(...chances) {
  const known = chances.map(numberOrNull).filter((chance) => chance !== null);
  return known.length ? Math.max(...known) : null;
}

export function normalizeWeatherApi(data, now = Date.now()) {
  const current = data?.current || {};
  const day0 = data?.forecast?.forecastday?.[0] || null;
  const hour = currentHour(day0?.hour, now);
  const astro = day0?.astro || {};

  return {
    temperature: current.temp_c ?? null,
    apparentTemperature: current.feelslike_c ?? null,
    currentUntil: currentUntil(numberOrNull(current.last_updated_epoch)),
    precipitation: current.precip_mm ?? null,
    precipitationProbability:
      precipitationChance(hour?.chance_of_rain, hour?.chance_of_snow) ??
      precipitationChance(day0?.day?.daily_chance_of_rain, day0?.day?.daily_chance_of_snow),
    dewPoint: current.dewpoint_c ?? null,
    windSpeed: current.wind_kph ?? null,
    windDirection: current.wind_degree ?? null,
    windGust: current.gust_kph ?? null,
    humidity: current.humidity ?? null,
    pressure: current.pressure_mb ?? null,
    cloudCover: current.cloud ?? null,
    visibility: kilometersToMeters(current.vis_km),
    uvIndex: current.uv ?? hour?.uv ?? day0?.day?.uv ?? null,
    weatherCode:
      weatherApiCodeToWeatherCode(current.condition?.code) ??
      iconNameToWeatherCode(current.condition?.text),
    iconName: current.condition?.text ?? null,
    sunrise: toLocalDayMinutes(astro.sunrise),
    sunset: toLocalDayMinutes(astro.sunset),
    raw: data,
  };
}
