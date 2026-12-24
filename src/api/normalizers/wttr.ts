import {
  iconNameToWeatherCode,
  numberOrNull,
  toLocalDayMinutes,
  wttrCodeToWeatherCode,
} from '../../utils/weatherMath.ts';

/** Slots start at 0, 300 ... 2100 local time. The answer does not name its zone, so this is exact only for places on Prague time. */
function currentSlot(hours, now) {
  if (!Array.isArray(hours)) return null;
  const minutes = toLocalDayMinutes(now);
  return hours.filter((hour) => numberOrNull(hour.time) / 100 <= minutes / 60).at(-1) ?? hours[0];
}

export function normalizeWttr(data, now = Date.now()) {
  const current = data?.current_condition?.[0] || {};
  const astro = data?.weather?.[0]?.astronomy?.[0] || {};
  const hour = currentSlot(data?.weather?.[0]?.hourly, now);

  return {
    temperature: numberOrNull(current.temp_C),
    apparentTemperature: numberOrNull(current.FeelsLikeC),
    precipitation: numberOrNull(current.precipMM),
    precipitationProbability: numberOrNull(hour?.chanceofrain),
    dewPoint: numberOrNull(current.DewPointC),
    windSpeed: numberOrNull(current.windspeedKmph),
    windDirection: numberOrNull(current.winddirDegree),
    windGust: numberOrNull(current.WindGustKmph),
    humidity: numberOrNull(current.humidity),
    pressure: numberOrNull(current.pressure),
    cloudCover: numberOrNull(current.cloudcover),
    visibility: numberOrNull(current.visibility) !== null ? numberOrNull(current.visibility) * 1000 : null,
    uvIndex: numberOrNull(current.uvIndex),
    weatherCode: wttrCodeToWeatherCode(current.weatherCode) ?? iconNameToWeatherCode(current.weatherDesc?.[0]?.value),
    iconName: current.weatherDesc?.[0]?.value ?? null,
    sunrise: toLocalDayMinutes(astro.sunrise),
    sunset: toLocalDayMinutes(astro.sunset),
    raw: data
  };
}
