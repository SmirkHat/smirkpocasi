import { iconNameToWeatherCode, kilometersToMeters, numberOrNull } from '../../utils/weatherMath.ts';
import { currentUntil } from './currentUntil.ts';

/** Prefer first non-empty period from conditions or forecast. */
function pickPeriod(data) {
  const fromConditions = data?.conditions?.periods?.[0];
  if (fromConditions) return fromConditions;
  const periods = data?.forecast?.periods;
  if (!Array.isArray(periods) || !periods.length) return null;
  const now = Date.now();
  let best = periods[0];
  let bestDelta = Infinity;
  for (const period of periods) {
    const t = Date.parse(period?.dateTimeISO) || (period?.timestamp || 0) * 1000;
    if (!t) continue;
    const delta = Math.abs(t - now);
    if (delta < bestDelta) {
      best = period;
      bestDelta = delta;
    }
  }
  return best;
}

export function normalizeXweather(data) {
  const period = pickPeriod(data) || {};
  const phrase = period.weatherPrimary || period.weather || null;

  return {
    id: 'xweather',
    temperature: numberOrNull(period.tempC ?? period.avgTempC),
    apparentTemperature: numberOrNull(period.feelslikeC ?? period.avgFeelslikeC),
    currentUntil: currentUntil(period.dateTimeISO ?? numberOrNull(period.timestamp)),
    precipitation: numberOrNull(period.precipMM),
    precipitationProbability: numberOrNull(period.pop),
    dewPoint: numberOrNull(period.dewpointC),
    windSpeed: numberOrNull(period.windSpeedKPH),
    windDirection: numberOrNull(period.windDirDEG),
    windGust: numberOrNull(period.windGustKPH),
    humidity: numberOrNull(period.humidity),
    pressure: numberOrNull(period.pressureMB),
    cloudCover: numberOrNull(period.sky),
    visibility: kilometersToMeters(period.visibilityKM),
    uvIndex: numberOrNull(period.uvi),
    weatherCode: iconNameToWeatherCode(phrase),
    iconName: phrase,
    symbolCode: period.weatherPrimaryCoded || period.icon || null,
    raw: data,
  };
}
