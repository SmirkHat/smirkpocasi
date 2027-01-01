import type { AirStation } from '../hooks/useAirMap'

/** The classes of ČHMÚ from the best. Two share a name, and the letter tells them apart. */
export const AIR_CLASSES = [
  { level: '1A', color: '#4ade80', name: 'Velmi dobrá až dobrá' },
  { level: '1B', color: '#a3e635', name: 'Velmi dobrá až dobrá' },
  { level: '2A', color: '#fde047', name: 'Přijatelná' },
  { level: '2B', color: '#fba33b', name: 'Přijatelná' },
  { level: '3A', color: '#fb5252', name: 'Zhoršená až špatná' },
  { level: '3B', color: '#d879ed', name: 'Zhoršená až špatná' },
]

const EARTH_KM = 6371
const radians = (degrees: number) => (degrees * Math.PI) / 180

function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const half = Math.sin(radians(b.lat - a.lat) / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lon - a.lon) / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.sqrt(half))
}

export function stationsByDistance(stations: AirStation[], place: { lat: number; lon: number }) {
  return stations.map((station) => ({ station, km: distanceKm(place, station) })).sort((a, b) => a.km - b.km)
}

export function countByClass(stations: Pick<AirStation, 'indexLevel'>[]) {
  return AIR_CLASSES.map((entry) => ({ ...entry, count: stations.filter(({ indexLevel }) => indexLevel === entry.level).length }))
}
