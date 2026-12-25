import {
  iconNameToWeatherCode,
  kilometersToMeters,
  numberOrNull,
  toLocalDayMinutes,
  weatherComIconCodeToWeatherCode,
} from '../../utils/weatherMath.ts';
import { currentUntil } from './currentUntil.ts';

function firstHourly(hourly, key) {
  const values = hourly?.[key];
  if (!Array.isArray(values)) return null;
  return numberOrNull(values.find((value) => value !== null && value !== undefined));
}

/**
 * Normalize weather.com (The Weather Channel) unofficial web API payload.
 * Expects { current, hourly } from our /api/weathercom proxy (units=m).
 */
export function normalizeWeatherCom(data) {
  const current = data?.current || data || {};
  const hourly = data?.hourly || {};
  const phrase = current.wxPhraseLong || current.wxPhraseMedium || current.cloudCoverPhrase || null;

  return {
    id: 'weathercom',
    temperature: numberOrNull(current.temperature),
    apparentTemperature: numberOrNull(current.temperatureFeelsLike),
    currentUntil: currentUntil(numberOrNull(current.validTimeUtc)),
    precipitation: numberOrNull(current.precip1Hour),
    precipitationProbability:
      numberOrNull(current.precipChance) ?? firstHourly(hourly, 'precipChance'),
    dewPoint: numberOrNull(current.temperatureDewPoint),
    windSpeed: numberOrNull(current.windSpeed),
    windDirection: numberOrNull(current.windDirection),
    windGust: numberOrNull(current.windGust),
    humidity: numberOrNull(current.relativeHumidity),
    pressure: numberOrNull(current.pressureMeanSeaLevel),
    cloudCover: numberOrNull(current.cloudCover),
    visibility: kilometersToMeters(current.visibility),
    uvIndex: numberOrNull(current.uvIndex),
    weatherCode:
      weatherComIconCodeToWeatherCode(current.iconCode) ?? iconNameToWeatherCode(phrase),
    iconName: phrase,
    sunrise: toLocalDayMinutes(current.sunriseTimeLocal ?? current.sunriseTimeUtc),
    sunset: toLocalDayMinutes(current.sunsetTimeLocal ?? current.sunsetTimeUtc),
    raw: data,
  };
}
