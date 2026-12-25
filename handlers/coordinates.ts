import { numberOrNull } from '../src/utils/weatherMath'

/** Null unless both are real places on Earth. `Number('')` and `Number(null)` are 0, a point in the Atlantic. */
export function parseCoordinates(query: { lat?: unknown; lon?: unknown }) {
  const lat = numberOrNull(query.lat)
  const lon = numberOrNull(query.lon)
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat, lon }
}

/** Czechia and a little around it, where the Czech sources are asked. */
export function inCzechia(lat: number, lon: number) {
  return lat >= 48.3 && lat <= 51.2 && lon >= 11.8 && lon <= 19.1
}

/**
 * Where Prague time is the local time for certain: Germany, Austria, Czechia, Slovakia and Poland.
 * The borders are drawn inside it, because a wrong guess dates the whole forecast wrong.
 */
export function usesPragueTime(lat: number, lon: number) {
  return lat >= 47.7 && lat <= 54 && lon >= 6.5 && lon <= 22.1
}
