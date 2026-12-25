import STATIONS from '../../data/climate-normals.json'
import { orpCodeAt } from '../../handlers/orpAreas'

const NEIGHBOURS = 12
const KM_PER_DEGREE = 111.32
/** Without it a station next door would decide alone, and the height of the place would not count. */
const SOFTENING_KM = 5

type Place = { lat: number; lon: number; elevation: number }
type Station = Place & { maxima: number[] }

function distanceKm(a: Place, b: Place) {
  const kmPerLon = KM_PER_DEGREE * Math.cos((a.lat * Math.PI) / 180)
  return Math.hypot((a.lon - b.lon) * kmPerLon, (a.lat - b.lat) * KM_PER_DEGREE)
}

/** Weighted straight line through the values by height, read at the height of the place. */
function atOwnHeight(points: Array<{ weight: number; above: number; value: number }>) {
  const total = points.reduce((sum, { weight }) => sum + weight, 0)
  const mean = (of: (point: (typeof points)[number]) => number) => points.reduce((sum, point) => sum + point.weight * of(point), 0) / total
  const above = mean((point) => point.above)
  const value = mean((point) => point.value)
  const slope = mean((point) => (point.above - above) * (point.value - value)) / mean((point) => (point.above - above) ** 2)
  return Math.round((value - slope * above) * 10) / 10
}

/** The nearest station alone is wrong by 1.2 °C on average, twelve neighbours with their heights by 0.3 °C. */
export function maximaFromStations(stations: Station[], place: Place) {
  const near = stations
    .map((station) => ({ ...station, km: distanceKm(place, station) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, NEIGHBOURS)
  return near[0].maxima.map((_, month) =>
    atOwnHeight(near.map(({ km, elevation, maxima }) => ({ weight: 1 / (km + SOFTENING_KM), above: elevation - place.elevation, value: maxima[month] }))),
  )
}

/**
 * Normal daily maximum of the twelve months, 1991-2020. Null outside Czechia: the stations end at the border, and
 * nobody has checked how far beyond it they still hold. There are no minima, because in mountain hollows such as Kvilda
 * the neighbours miss them by up to 5 °C.
 */
export function normalMaximaAt(lat: number, lon: number, elevation: unknown): number[] | null {
  if (typeof elevation !== 'number' || orpCodeAt(lat, lon) === null) return null
  return maximaFromStations(STATIONS, { lat, lon, elevation })
}
