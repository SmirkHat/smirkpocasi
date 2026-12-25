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

/** Every outline with the rectangle in which it can matter, a little larger than the outline itself. */
const OUTLINES = ORP_AREAS.flatMap(({ code, rings }) =>
  rings.map((ring) => {
    const [lons, lats] = [0, 1].map((axis) => ring.map((point) => point[axis]))
    const margin = BORDER_TOLERANCE_KM / KM_PER_DEGREE
    // A degree of longitude is shorter, but in Czechia never by half.
    const [west, east] = [Math.min(...lons) - 2 * margin, Math.max(...lons) + 2 * margin]
    const [south, north] = [Math.min(...lats) - margin, Math.max(...lats) + margin]
    return { code, ring, isNear: ([lon, lat]: Point) => lon >= west && lon <= east && lat >= south && lat <= north }
  }),
)

/**
 * Code of the district (ORP) that ČHMÚ issues warnings for, or null outside Czechia.
 * An even number of rings around a point means it lies in a hole, such as Praha inside Černošice.
 */
export function orpCodeAt(lat: number, lon: number): number | null {
  const point: Point = [lon, lat]
  // Places abroad are near none of them. Measuring the way to every border would block the server for milliseconds.
  const near = OUTLINES.filter(({ isNear }) => isNear(point))
  const around = near.filter(({ ring }) => isInside(ring, point)).map(({ code }) => code)
  const own = around.find((code) => around.filter((other) => other === code).length % 2 === 1)
  if (own !== undefined) return own

  let nearest = { code: null as number | null, km: BORDER_TOLERANCE_KM }
  for (const { code, ring } of near) {
    const km = distanceToRingKm(ring, point)
    if (km < nearest.km) nearest = { code, km }
  }
  return nearest.code
}
