import { MAP_DELAY_MS, MAP_STEP_MS, distanceKm, mapStamp, readMapFile, type MapElement } from '../../handlers/chmi'
import { MOUNTAIN_PLACES } from '../config/mountainPlaces'
import type { SunReport } from '../utils/inversionLine'
import { endOf } from '../utils/mountainText'
import { toLocalDayMinutes } from '../utils/weatherMath'
import { createDataset } from './dataset'
import type { Place, SafeUntil, Station } from './mountains'

const MINUTE_MS = 60 * 1000

const SUN_HOUR_STEPS = 6
/** Some stations are always one or two readings behind the rest. */
const SUN_LATE_STEPS = 2

/** Seconds of sunshine in the ten minutes before each time. */
export type Sunshine = { newest: number; stations: Map<string, Map<number, number>> }

export const sunshine = createDataset<Sunshine>({
  ttlMs: 30 * MINUTE_MS,
  renewsAt: ({ newest }) => newest + MAP_STEP_MS + MAP_DELAY_MS,
  load: async (previous, signal) => {
    const newest = Math.floor((Date.now() - MAP_DELAY_MS) / MAP_STEP_MS) * MAP_STEP_MS
    const oldest = newest - (SUN_HOUR_STEPS + SUN_LATE_STEPS - 1) * MAP_STEP_MS
    const from = previous ? Math.max(oldest, previous.newest + MAP_STEP_MS) : oldest
    const times = Array.from({ length: (newest - from) / MAP_STEP_MS + 1 }, (_, step) => from + step * MAP_STEP_MS)
    const files = await Promise.all(times.map((time) => readMapFile(`10m/SSV10M/${mapStamp(time)}`, signal)))
    if (files.some((file) => !file)) throw new Error('ČHMÚ map lacks sunshine')

    const stations: Sunshine['stations'] = new Map()
    const add = (id: string, time: number, seconds: number) => {
      if (time < oldest) return
      if (!stations.has(id)) stations.set(id, new Map())
      stations.get(id)!.set(time, seconds)
    }
    previous?.stations.forEach((readings, id) => readings.forEach((seconds, time) => add(id, time, seconds)))
    // Each reading keeps its own time, because the file of a moment holds older ones for the stations that are behind.
    files.forEach((file) => file!.forEach(({ value, time }, id) => add(id, Date.parse(time), value)))
    return { newest, stations }
  },
})

/** Sunshine of a station in its last full hour, or null when a reading of it is missing or old. */
function lastHour(readings: Map<number, number> | undefined, newest: number) {
  if (!readings?.size) return null
  const until = Math.max(...readings.keys())
  const steps = Array.from({ length: SUN_HOUR_STEPS }, (_, step) => readings.get(until - step * MAP_STEP_MS))
  if (until < newest - SUN_LATE_STEPS * MAP_STEP_MS || steps.some((seconds) => seconds === undefined)) return null
  return { until, seconds: steps.reduce<number>((sum, seconds) => sum + seconds!, 0), latest: steps[0]! }
}

/** Every sunshine station around the visitor has to agree that there was none. */
const LOWLAND = { km: 25, meters: 300 }
const SUN_TRIP = { km: 80, climb: 400 }
/**
 * On 70 winter days at 30 towns the mountain still had sun an hour later in 90 % of cases, and two hours later in 77 %.
 * Without the last condition it was 85 and 73 %: a mountain that is hardly colder than the lowland stands above an
 * inversion, and that holds longer than a gap in the clouds.
 */
const SUNNY = { secondsInHour: 54 * 60, secondsInLatest: 5 * 60, maxCoolingPer100m: 0.3 }
const FIRST_CLOUDY_CODE = 3
/** After sunrise a sunshine recorder needs a while, and two hours before sunset it is late for a trip. */
const DAYLIGHT_MARGIN = { afterSunrise: 90, beforeSunset: 120 }

/** What the page shows for the place; sunrise and sunset in minutes of the Czech day. */
export type Sky = { temperature?: number | null; weatherCode?: number | null; sunrise?: number | null; sunset?: number | null }

export function sunAbove(
  place: Place,
  sky: Sky,
  stations: Station[],
  { newest, stations: readings }: Sunshine,
  temperatures: MapElement,
  now: number,
  safeUntil: SafeUntil,
): SunReport | null {
  const minute = toLocalDayMinutes(new Date(now).toISOString())
  const { temperature: ours, weatherCode, sunrise, sunset } = sky
  if (minute === null || ours == null || weatherCode == null || sunrise == null || sunset == null) return null
  if (weatherCode < FIRST_CLOUDY_CODE) return null
  if (minute < sunrise + DAYLIGHT_MARGIN.afterSunrise || minute > sunset - DAYLIGHT_MARGIN.beforeSunset) return null

  const measured = stations.flatMap((station) => {
    const hour = lastHour(readings.get(station.id), newest)
    return hour ? [{ station, hour, km: distanceKm(place.lat, place.lon, station.lat, station.lon), climb: station.elevation - place.elevation }] : []
  })
  const lowland = measured.filter(({ station, km, climb }) => !MOUNTAIN_PLACES[station.id] && km <= LOWLAND.km && Math.abs(climb) <= LOWLAND.meters)
  if (!lowland.length || lowland.some(({ hour }) => hour.seconds > 0)) return null

  const [closest] = measured.flatMap(({ station, hour, km, climb }) => {
    const temperature = temperatures.get(station.id)?.value
    if (!MOUNTAIN_PLACES[station.id] || temperature === undefined || km > SUN_TRIP.km || climb < SUN_TRIP.climb) return []
    if (hour.seconds < SUNNY.secondsInHour || hour.latest < SUNNY.secondsInLatest) return []
    if ((ours - temperature) / (climb / 100) >= SUNNY.maxCoolingPer100m) return []
    const safe = safeUntil(station)
    if (safe === null) return []
    return [{ ...MOUNTAIN_PLACES[station.id], temperature, elevation: Math.round(station.elevation), distanceKm: Math.round(km), measuredAt: new Date(hour.until).toISOString(), safeUntil: endOf(safe) }]
  }).sort((a, b) => a.distanceKm - b.distanceKm)
  return closest ?? null
}
