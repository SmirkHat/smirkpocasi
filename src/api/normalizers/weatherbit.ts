import {
  calculateDewPoint,
  iconNameToWeatherCode,
  kilometersToMeters,
  metersPerSecondToKmh,
  numberOrNull,
  toLocalDayMinutes,
} from '../../utils/weatherMath.ts';
import { currentUntil } from './currentUntil.ts';

/**
 * Weatherbit weather.code → WMO (codes align closely with OpenWeather-style codes).
 * https://www.weatherbit.io/api/codes
 */
export function weatherbitCodeToWmo(code) {
  const id = Number(code);
  if (!Number.isFinite(id)) return null;
  if (id === 800) return 0;
  if (id === 801) return 1;
  if (id === 802) return 2;
  if (id === 803 || id === 804) return 3;
  if (id === 741 || id === 751 || id === 761 || id === 771) return 45;
  if (id >= 200 && id < 300) return 95;
  if (id >= 300 && id < 400) return 51;
  if (id === 500 || id === 520) return 61;
  if (id === 501 || id === 521) return 63;
  if (id >= 502 && id < 600) return 65;
  if (id === 600 || id === 620) return 71;
  if (id === 601 || id === 621) return 73;
  if (id >= 602 && id < 700) return 75;
  return null;
}

export function normalizeWeatherbit(data) {
  const current = data?.current || {};
  const temperature = numberOrNull(current.temp);
  const humidity = numberOrNull(current.rh);
  const phrase = current.weather?.description || current.weather?.code || null;

  return {
    id: 'weatherbit',
    temperature,
    apparentTemperature: numberOrNull(current.app_temp),
    currentUntil: currentUntil(numberOrNull(current.ts)),
    precipitation: numberOrNull(current.precip),
    precipitationProbability: numberOrNull(current.pop),
    dewPoint: numberOrNull(current.dewpt) ?? calculateDewPoint(temperature, humidity),
    windSpeed: metersPerSecondToKmh(current.wind_spd),
    windDirection: numberOrNull(current.wind_dir),
    windGust: metersPerSecondToKmh(current.gust ?? current.wind_gust_spd),
    humidity,
    pressure: numberOrNull(current.slp ?? current.pres),
    cloudCover: numberOrNull(current.clouds),
    visibility: kilometersToMeters(current.vis),
    uvIndex: numberOrNull(current.uv),
    weatherCode:
      weatherbitCodeToWmo(current.weather?.code) ?? iconNameToWeatherCode(phrase),
    iconName: phrase,
    symbolCode: current.weather?.code ?? current.weather?.icon ?? null,
    sunrise: toLocalDayMinutes(current.sunrise ?? data?.daily?.[0]?.sunrise_ts),
    sunset: toLocalDayMinutes(current.sunset ?? data?.daily?.[0]?.sunset_ts),
    raw: data,
  };
}
