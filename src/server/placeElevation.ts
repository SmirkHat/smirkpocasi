import { chmiStations } from '../../handlers/chmi'
import { distanceMeters } from '../utils/locationPolicy'

const NEIGHBOURS = 8
/** Without it a station next door would decide alone. */
const SOFTENING_KM = 0.5
/** Every Czech town and village has a station within 14 km. Further away nobody has checked the estimate. */
const REACH_KM = 15
/** How much of the weight counts, from the lowest station up. Stations stand on hills as well, and people live under them. */
const LOWER_SHARE = 0.8
/** The same in the mountains without a station nearby, where the place is most likely in a valley between those around. */
const LOWER_SHARE_IN_VALLEYS = 0.4
const MOUNTAINS = { spread: 600, nearestKm: 5 }
const MAX_KNOWN_PLACES = 5000

type Coordinates = { lat: number; lon: number }
type Station = Coordinates & { elevation: number }

/** What Open-Meteo said about the places that somebody has asked for. Mountains do not move, so it never expires. */
const known = new Map<string, number>()

function keyOf({ lat, lon }: Coordinates) {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`
}

export function rememberElevation(place: Coordinates, elevation: unknown) {
  if (typeof elevation !== 'number' || !Number.isFinite(elevation)) return
  if (known.size >= MAX_KNOWN_PLACES) known.delete(known.keys().next().value as string)
  known.set(keyOf(place), elevation)
}

/**
 * Altitude of a place from the stations around, or null when none is close. Checked on the 10,491 Czech towns and
 * villages, weighted by their people: off by 29 m on average, and by more than 200 m, which is 1.3 °C, for 0.2 % of them.
 * A plain mean by distance is off by 34 m, and by more than 200 m for 1.2 %.
 */
export function elevationFromStations(stations: Station[], place: Coordinates) {
  const near = stations
    .map((station) => ({ elevation: station.elevation, km: distanceMeters(place, station) / 1000 }))
    .sort((a, b) => a.km - b.km)
    .slice(0, NEIGHBOURS)
  if (!near.length || near[0].km > REACH_KM) return null

  const fromLowest = near.map(({ elevation, km }) => ({ elevation, weight: 1 / (km + SOFTENING_KM) ** 2 })).sort((a, b) => a.elevation - b.elevation)
  const spread = fromLowest[fromLowest.length - 1].elevation - fromLowest[0].elevation
  const share = spread > MOUNTAINS.spread && near[0].km > MOUNTAINS.nearestKm ? LOWER_SHARE_IN_VALLEYS : LOWER_SHARE
  const counted = fromLowest.reduce((sum, { weight }) => sum + weight, 0) * share
  let left = counted
  let sum = 0
  for (const { elevation, weight } of fromLowest) {
    const used = Math.min(left, weight)
    sum += elevation * used
    left -= used
  }
  return Math.round(sum / counted)
}

/** Altitude of a place without asking anybody, or null when it is not known. */
export function elevationAtHand(place: Coordinates): number | null {
  const exact = known.get(keyOf(place))
  if (exact !== undefined) return exact
  const stations = (chmiStations.atHand()?.stations ?? []).filter(({ elevation }) => Number.isFinite(elevation)) as Station[]
  return elevationFromStations(stations, place)
}
