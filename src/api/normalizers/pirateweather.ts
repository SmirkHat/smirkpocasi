import {
  fractionToPercent,
  iconNameToWeatherCode,
  kilometersToMeters,
  metersPerSecondToKmh,
  toLocalDayMinutes,
} from '../../utils/weatherMath.ts';
import { currentUntil } from './currentUntil.ts';

export function normalizePirateWeather(data) {
  const current = data?.currently || {};
  const today = data?.daily?.data?.[0] || {};

  return {
    temperature: current.temperature ?? null,
    apparentTemperature: current.apparentTemperature ?? null,
    currentUntil: currentUntil(current.time),
    precipitation: current.precipIntensity ?? null,
    precipitationProbability: fractionToPercent(current.precipProbability),
    dewPoint: current.dewPoint ?? null,
    windSpeed: metersPerSecondToKmh(current.windSpeed),
    windDirection: current.windBearing ?? null,
    windGust: metersPerSecondToKmh(current.windGust),
    humidity: fractionToPercent(current.humidity),
    pressure: current.pressure ?? null,
    cloudCover: fractionToPercent(current.cloudCover),
    visibility: kilometersToMeters(current.visibility),
    uvIndex: current.uvIndex ?? null,
    weatherCode: iconNameToWeatherCode(current.icon ?? current.summary),
    iconName: current.icon ?? current.summary ?? null,
    sunrise: toLocalDayMinutes(today.sunriseTime),
    sunset: toLocalDayMinutes(today.sunsetTime),
    raw: data,
  };
}
