import ORP_AREAS from '../data/orp-areas.json'

const KM_PER_DEGREE = 111.32
/** The outlines are simplified, so a place near a border can fall just outside every one of them. */
const BORDER_TOLERANCE_KM = 1

export type Point = [number, number]

export function isInside(ring: number[][], [x, y]: Point) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function distanceToRingKm(ring: number[][], [lon, lat]: Point) {
  const kmPerLon = KM_PER_DEGREE * Math.cos((lat * Math.PI) / 180)
  const local = ring.map(([x, y]) => [(x - lon) * kmPerLon, (y - lat) * KM_PER_DEGREE])
  let nearest = Infinity
  for (let i = 1; i < local.length; i += 1) {
    const [ax, ay] = local[i - 1]
    const [dx, dy] = [local[i][0] - ax, local[i][1] - ay]
    const length = dx * dx + dy * dy
    const along = length ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length)) : 0
    nearest = Math.min(nearest, Math.hypot(ax + along * dx, ay + along * dy))
  }
  return nearest
}

/**
 * Code of the district (ORP) that ČHMÚ issues warnings for, or null outside Czechia.
 * An even number of rings around a point means it lies in a hole, such as Praha inside Černošice.
 */
export function orpCodeAt(lat: number, lon: number): number | null {
  const point: Point = [lon, lat]
  for (const { code, rings } of ORP_AREAS) {
    if (rings.filter((ring) => isInside(ring, point)).length % 2 === 1) return code
  }

  let nearest = { code: null as number | null, km: BORDER_TOLERANCE_KM }
  for (const { code, rings } of ORP_AREAS) {
    for (const ring of rings) {
      const km = distanceToRingKm(ring, point)
      if (km < nearest.km) nearest = { code, km }
    }
  }
  return nearest.code
}
