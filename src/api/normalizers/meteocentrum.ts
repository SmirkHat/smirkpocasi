import {
  calculateDewPoint,
  iconNameToWeatherCode,
  kilometersToMeters,
  metersPerSecondToKmh,
  numberOrNull,
  toLocalDayMinutes,
} from '../../utils/weatherMath.ts'
import { wallTimeToEpoch } from '../meteocentrum.ts'
import { currentUntil } from './currentUntil.ts'
import { meteosourceIconToWeatherCode } from './meteosource.ts'

/**
 * Meteocentrum numbers its weather icons exactly as Meteosource does — 1 to 36, day and night apart, 10 to 15 for rain
 * and 16 to 22 for snow. Its page draws `/static/img/ico/weather/7.svg` for "Zataženo", which Meteosource calls
 * overcast, so the icons are read with the mapping that already exists.
 */
function windInKmh(value: unknown, unit: string | null | undefined) {
  const speed = numberOrNull(value)
  if (speed === null) return null
  return unit === 'm/s' ? metersPerSecondToKmh(speed) : speed
}

/** A row of the reading table on `/aktualni-pocasi/{slug}`, e.g. `tlak` → { value: 1000, unit: 'hPa' }. */
function reading(observation: any, key: string) {
  return observation?.readings?.[key] as { value: number | null; unit: string | null } | undefined
}

/** The first hour of the meteogram, written in the timezone its payload names — UTC on every answer seen. */
function firstMeteogramHour(meteogram: any) {
  const point = meteogram?.hourly?.data?.[0]
  if (!point?.date) return { point: null, at: null }
  const zone = String(meteogram?.timezone || 'UTC')
  const at = zone === 'UTC' ? Date.parse(`${point.date}Z`) : wallTimeToEpoch(zone, point.date)
  return { point, at: Number.isFinite(at) ? at : null }
}

/**
 * Meteocentrum as one source of the consensus.
 *
 * Three answers can be behind it: their reading page, which is their own "now"; the minute block of the forecast page,
 * which is a nowcast of it; and the first hour of the meteogram, which is the hour it is in. The reading wins where it
 * exists, the meteogram fills the wind, cloud, rain and UV the forecast page does not carry for "now".
 */
export function normalizeMeteocentrum(data: any) {
  const current = data?.forecast?.current || {}
  const hour = Array.isArray(data?.forecast?.hours) ? data.forecast.hours[0] || {} : {}
  const observation = data?.observation || null
  const { point, at } = firstMeteogramHour(data?.meteogram)

  const temperature =
    numberOrNull(observation?.temperature) ?? numberOrNull(current.temperature) ?? numberOrNull(point?.temperature)
  const humidity = numberOrNull(reading(observation, 'vlhkost')?.value) ?? numberOrNull(point?.humidity) ?? numberOrNull(hour.humidity)
  const iconNumber = numberOrNull(current.iconNumber) ?? numberOrNull(point?.icon) ?? numberOrNull(hour.iconNumber)
  const observedWind = reading(observation, 'vítr')
  const observedGust = reading(observation, 'nárazy větru')
  const nowAt = current.time ? Date.parse(current.time) : at
  // The forecast page timestamps "now" directly; the meteogram starts at the current UTC hour, like Meteosource.
  const validHours = current.time ? 1 : 2

  return {
    id: 'meteocentrum',
    temperature,
    apparentTemperature:
      numberOrNull(observation?.apparentTemperature) ?? numberOrNull(point?.feels_like) ?? numberOrNull(hour.apparentTemperature),
    currentUntil: currentUntil(Number.isFinite(nowAt) ? new Date(nowAt).toISOString() : null, validHours),
    precipitation: numberOrNull(point?.precipitation?.total) ?? numberOrNull(hour.precipitation),
    precipitationProbability:
      numberOrNull(point?.probability?.precipitation) ?? numberOrNull(hour.precipitationProbability),
    dewPoint:
      numberOrNull(reading(observation, 'rosný bod')?.value) ??
      numberOrNull(point?.dew_point) ??
      calculateDewPoint(temperature, humidity),
    windSpeed: observedWind
      ? windInKmh(observedWind.value, observedWind.unit)
      : windInKmh(point?.wind?.speed, 'm/s') ?? numberOrNull(hour.windSpeed),
    windDirection: numberOrNull(point?.wind?.angle) ?? numberOrNull(hour.windDirection),
    windGust: observedGust
      ? windInKmh(observedGust.value, observedGust.unit)
      : windInKmh(point?.wind?.gusts, 'm/s') ?? numberOrNull(hour.windGust),
    humidity,
    pressure: numberOrNull(reading(observation, 'tlak')?.value) ?? numberOrNull(point?.pressure) ?? numberOrNull(hour.pressure),
    cloudCover:
      numberOrNull(reading(observation, 'oblačnost')?.value) ??
      numberOrNull(point?.cloud_cover?.total) ??
      numberOrNull(hour.cloudCover),
    visibility: kilometersToMeters(point?.visibility),
    uvIndex: numberOrNull(point?.uv_index) ?? numberOrNull(hour.uvIndex),
    weatherCode: meteosourceIconToWeatherCode(iconNumber) ?? iconNameToWeatherCode(current.condition ?? point?.summary),
    iconName: current.condition ?? point?.summary ?? hour.condition ?? null,
    symbolCode: iconNumber === null ? null : `meteocentrum:${iconNumber}`,
    sunrise: toLocalDayMinutes(data?.forecast?.sun?.sunrise ?? observation?.sunrise),
    sunset: toLocalDayMinutes(data?.forecast?.sun?.sunset ?? observation?.sunset),
    raw: data,
  }
}
