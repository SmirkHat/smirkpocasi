import { numberOrNull } from '../src/utils/weatherMath'

/** Null unless both are real places on Earth. `Number('')` and `Number(null)` are 0, a point in the Atlantic. */
export function parseCoordinates(query: { lat?: unknown; lon?: unknown }) {
  const lat = numberOrNull(query.lat)
  const lon = numberOrNull(query.lon)
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat, lon }
}
