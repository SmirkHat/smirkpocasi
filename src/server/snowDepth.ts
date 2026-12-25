import { distanceKm, mapStamp, readMapFile, type MapElement } from '../../handlers/chmi'
import { MOUNTAIN_PLACES } from '../config/mountainPlaces'
import { endOf } from '../utils/mountainText'
import type { SnowReport } from '../utils/snowLine'
import { createDataset } from './dataset'
import type { Place, SafeUntil, Station } from './mountains'

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** Snow is measured at 7:00 in winter time, which is 6:00 UTC all year. */
const SNOW_MEASURED_AT_MS = 6 * HOUR_MS
const SNOW_LATE_AFTER_MS = 1.5 * HOUR_MS

type SnowDepths = { measuredAt: number; today: MapElement; before: MapElement | null }

export const snowDepths = createDataset<SnowDepths | null>({
  // Observers report during the morning, so the file of the day is read again a few times. Without any file the source
  // is probably down for a moment.
  ttlMs: (depths) => (depths ? 2 * HOUR_MS : 10 * MINUTE_MS),
  renewsAt: (depths) => (depths ? depths.measuredAt + DAY_MS + SNOW_LATE_AFTER_MS : Infinity),
  keepOnErrorMs: DAY_MS,
  load: async (previous, signal) => {
    const read = (day: number) => readMapFile(`dly/SCE/${mapStamp(day)}`, signal)
    const midnight = Math.floor(Date.now() / DAY_MS) * DAY_MS
    const today = await read(midnight)
    const day = today ? midnight : midnight - DAY_MS
    const measuredAt = day + SNOW_MEASURED_AT_MS
    if (!today && previous?.measuredAt === measuredAt) return previous
    const newest = today ?? (await read(day))
    if (!newest) return null
    const known = previous?.measuredAt === measuredAt ? previous.before : previous?.measuredAt === measuredAt - DAY_MS ? previous.today : null
    return { measuredAt, today: newest, before: known ?? (await read(day - DAY_MS)) }
  },
})

/** Two stations this close and this similar in altitude differ by 3 to 8 cm as a rule. Past it by half or more. */
const SAME_SNOW = { km: 10, meters: 200 }
const SNOW_HERE_FROM_CM = 5
/** About an hour by car, and enough snow for a sledge. */
const SNOW_TRIP = { km: 60, fromCm: 10 }
const LISTED_STATIONS = 4

/** A file can have the name of one day and hold the readings of another. */
function depthOn(day: number, depths: MapElement | null, id: string) {
  const reading = depths?.get(id)
  return reading && Math.floor(Date.parse(reading.time) / DAY_MS) === Math.floor(day / DAY_MS) ? reading.value : undefined
}

export function snowNear(place: Place, stations: Station[], { measuredAt, today, before }: SnowDepths, safeUntil: SafeUntil): SnowReport | null {
  const known = stations.flatMap((station) => {
    const { id, elevation, lat, lon } = station
    const cm = MOUNTAIN_PLACES[id] && depthOn(measuredAt, today, id)
    if (cm == null) return []
    const safe = safeUntil(station)
    if (safe === null) return []
    const previous = depthOn(measuredAt - DAY_MS, before, id)
    return [{
      ...MOUNTAIN_PLACES[id],
      cm: Math.round(cm),
      change: previous === undefined ? null : Math.round(cm - previous),
      elevation: Math.round(elevation),
      distanceKm: Math.round(distanceKm(place.lat, place.lon, lat, lon)),
      safe,
    }]
  }).sort((a, b) => a.distanceKm - b.distanceKm)

  const here = known.find((station) =>
    station.distanceKm <= SAME_SNOW.km && Math.abs(station.elevation - place.elevation) <= SAME_SNOW.meters && station.cm >= SNOW_HERE_FROM_CM)
  const trips = known.filter((station) => station !== here && station.distanceKm <= SNOW_TRIP.km && station.cm >= SNOW_TRIP.fromCm)
  const listed = [...(here ? [here] : []), ...trips].slice(0, LISTED_STATIONS)
  if (!listed.length) return null
  return {
    measuredAt: new Date(measuredAt).toISOString(),
    safeUntil: endOf(Math.min(...listed.map(({ safe }) => safe))),
    isHere: Boolean(here),
    stations: listed.map(({ safe: _, ...station }) => station),
  }
}
