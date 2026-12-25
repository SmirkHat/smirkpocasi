import {
  calculateDewPoint,
  metersPerSecondToKmh,
  numberOrNull,
  openWeatherMapCodeToWeatherCode,
  toLocalDayMinutes,
} from '../../utils/weatherMath.ts';
import { currentUntil } from './currentUntil.ts';

function precipitationValue(obj) {
  if (!obj) return null;
  if (obj.rain?.['1h'] != null || obj.snow?.['1h'] != null) {
    const rain = numberOrNull(obj.rain?.['1h']);
    const snow = numberOrNull(obj.snow?.['1h']);
    if (rain == null && snow == null) return null;
    return { value: (rain || 0) + (snow || 0), intervalMinutes: 60 };
  }
  if (obj.rain?.['3h'] != null || obj.snow?.['3h'] != null) {
    const rain = numberOrNull(obj.rain?.['3h']);
    const snow = numberOrNull(obj.snow?.['3h']);
    if (rain == null && snow == null) return null;
    return { value: (rain || 0) + (snow || 0), intervalMinutes: 180 };
  }
  return null;
}

/**
 * Accepts either legacy current-only payload or the new bundle
 * `{ current, forecast, pollution, onecall }`.
 */
export function normalizeOpenWeatherMap(data) {
  const isBundle = Boolean(data?.current || data?.forecast || data?.onecall || data?.pollution);
  const current = isBundle ? data.current || {} : data || {};
  const onecallCurrent = data?.onecall?.current;
  const temperature = numberOrNull(current.main?.temp) ?? numberOrNull(onecallCurrent?.temp);
  const humidity = numberOrNull(current.main?.humidity) ?? numberOrNull(onecallCurrent?.humidity);
  const weather = current.weather?.[0] || onecallCurrent?.weather?.[0];
  const forecast0 = data?.forecast?.list?.[0];
  const onecallHourly0 = data?.onecall?.hourly?.[0];
  const popRaw =
    numberOrNull(onecallHourly0?.pop) ??
    numberOrNull(forecast0?.pop) ??
    numberOrNull(data?.onecall?.daily?.[0]?.pop);
  const precipitationProbability = popRaw == null ? null : popRaw <= 1 ? popRaw * 100 : popRaw;
  const precipitation = precipitationValue(current) ?? precipitationValue(onecallCurrent) ?? precipitationValue(onecallHourly0);
  const observedAt = current.dt ?? onecallCurrent?.dt;

  return {
    id: 'openweathermap',
    temperature,
    apparentTemperature:
      numberOrNull(current.main?.feels_like) ?? numberOrNull(onecallCurrent?.feels_like),
    precipitation: precipitation?.value ?? null,
    precipitationIntervalMinutes: precipitation?.intervalMinutes ?? null,
    observedAt: observedAt ? new Date(observedAt * 1000).toISOString() : null,
    currentUntil: currentUntil(observedAt),
    precipitationProbability,
    dewPoint:
      numberOrNull(onecallCurrent?.dew_point) ?? calculateDewPoint(temperature, humidity),
    windSpeed:
      metersPerSecondToKmh(current.wind?.speed) ?? metersPerSecondToKmh(onecallCurrent?.wind_speed),
    windDirection: numberOrNull(current.wind?.deg) ?? numberOrNull(onecallCurrent?.wind_deg),
    windGust:
      metersPerSecondToKmh(current.wind?.gust) ?? metersPerSecondToKmh(onecallCurrent?.wind_gust),
    humidity,
    pressure: numberOrNull(current.main?.pressure) ?? numberOrNull(onecallCurrent?.pressure),
    cloudCover: numberOrNull(current.clouds?.all) ?? numberOrNull(onecallCurrent?.clouds),
    visibility: numberOrNull(current.visibility) ?? numberOrNull(onecallCurrent?.visibility),
    uvIndex: numberOrNull(onecallCurrent?.uvi) ?? numberOrNull(data?.onecall?.daily?.[0]?.uvi),
    weatherCode: openWeatherMapCodeToWeatherCode(weather?.id),
    iconName: weather?.description || weather?.main || null,
    sunrise: toLocalDayMinutes(
      onecallCurrent?.sunrise ?? current.sys?.sunrise ?? data?.onecall?.daily?.[0]?.sunrise,
    ),
    sunset: toLocalDayMinutes(
      onecallCurrent?.sunset ?? current.sys?.sunset ?? data?.onecall?.daily?.[0]?.sunset,
    ),
    raw: isBundle ? data : { current: data, forecast: null, pollution: null, onecall: null },
  };
}

/** Normalize OWM Air Pollution API payload → pollutant fields (μg/m³). */
export function normalizeOpenWeatherMapPollution(pollution) {
  const sample = pollution?.list?.[0];
  if (!sample) return null;
  const c = sample.components || {};
  return {
    aqi: numberOrNull(sample.main?.aqi), // 1–5 OWM scale — do not blend with EAQI
    pm25: numberOrNull(c.pm2_5),
    pm10: numberOrNull(c.pm10),
    no2: numberOrNull(c.no2),
    o3: numberOrNull(c.o3),
    so2: numberOrNull(c.so2),
    co: numberOrNull(c.co),
    nh3: numberOrNull(c.nh3),
    updatedAt: sample.dt ? new Date(sample.dt * 1000).toISOString() : null,
    scale: 'owm-1-5',
  };
}
