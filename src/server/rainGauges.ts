import { chmiStations, distanceKm, mapStamp, readMapFile, type MapElement } from '../../handlers/chmi'
import { createDataset, withoutLongWait } from './dataset'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const RENEW_MS = 10 * MINUTE_MS
/** A sum older than this says nothing about the rain now. */
const MAX_SUM_AGE_MS = 105 * MINUTE_MS
const NEARBY_KM = 25

/** The last hour's rain at every gauge of ČHMÚ, one file for the whole country. */
async function loadSums(_: MapElement | null, signal: AbortSignal): Promise<MapElement> {
  const newest = Math.floor(Date.now() / HOUR_MS) * HOUR_MS
  for (const endsAt of [newest, newest - HOUR_MS]) {
    const sums = await readMapFile(`1h/SRA1H/${mapStamp(endsAt)}`, signal)
    if (sums) return sums
  }
  throw new Error('ČHMÚ map has no hourly rain sums.')
}

export const hourlyRainSums = createDataset({ ttlMs: RENEW_MS, keepOnErrorMs: MAX_SUM_AGE_MS, load: loadSums })

type Stations = ReturnType<typeof chmiStations.atHand>

function isWetNear(list: Stations, sums: MapElement | null, lat: number, lon: number) {
  if (!list || !sums) return false
  return list.stations.some((station) => {
    const sum = sums.get(station.id)
    if (!sum || sum.value <= 0 || Date.now() - Date.parse(sum.time) > MAX_SUM_AGE_MS) return false
    return distanceKm(lat, lon, station.lat, station.lon) <= NEARBY_KM
  })
}

/** Whether any gauge around the place caught rain lately. False as well when nobody knows. */
export async function wetGaugeNear(lat: number, lon: number) {
  const [list, sums] = await Promise.all([withoutLongWait(chmiStations.current()), withoutLongWait(hourlyRainSums.current())])
  return isWetNear(list, sums, lat, lon)
}

/** The same from the files in memory. Nobody waits for a download here. */
export function wetGaugeNearAtHand(lat: number, lon: number) {
  return isWetNear(chmiStations.atHand(), hourlyRainSums.atHand(), lat, lon)
}
