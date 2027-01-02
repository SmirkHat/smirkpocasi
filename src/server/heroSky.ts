import { libreWxrCatalog } from '../../handlers/librewxr'
import { SKY_GRID, type HeroSky } from '../config/heroSky'
import { LIGHTNING_AREA } from '../config/lightning'
import { RADAR_MAX_NATIVE_ZOOM, RADAR_TILE_SIZE } from '../config/radar'
import { DBZ_OFFSET, FLAG, NO_DATA, decodeLevels } from '../utils/radarPixels'
import { worldPixel } from '../utils/radarTiles'
import { cloudsOver } from './cloudMap'
import { withoutLongWait } from './dataset'
import { lightning } from './lightning'
import { decodeAnyPng } from './radarImage'
import { ALOFT, UNKNOWN, MAP, dbzOf, isOnMap, mapPoint } from './radarMap'
import { radarPicture } from './radarRain'

type Place = { lat: number; lon: number }

const MINUTE_MS = 60_000
const KM_PER_DEGREE = 111.2
const MAX_RADAR_AGE_MS = 25 * MINUTE_MS
const MAX_FLASH_AGE_MS = 25 * MINUTE_MS
const FLASH_REACH_KM = 25
/** The picture stands without the sky first, so it may take a moment longer than what the page waits for. */
const WAIT_MS = 6000
const TILE_TIMEOUT_MS = 5000

/** Weaker echo is mostly no rain at the ground. */
const WEAKEST_DBZ = 8
const STRONGEST_DBZ = 44
const LIGHTEST = 0.15

function strength(dbz: number) {
  if (dbz < WEAKEST_DBZ) return 0
  const share = Math.min((dbz - WEAKEST_DBZ) / (STRONGEST_DBZ - WEAKEST_DBZ), 1)
  return Math.round(255 * (LIGHTEST + (1 - LIGHTEST) * share))
}

/** Middles of the squares. Over a hundred kilometres the map's stretching towards the poles does not matter. */
export function gridPoints({ lat, lon }: Place): Place[] {
  const { columns, rows } = SKY_GRID
  const lonPerKm = 1 / (KM_PER_DEGREE * Math.cos((lat * Math.PI) / 180))
  return Array.from({ length: columns * rows }, (_, index) => ({
    lat: lat + (rows / 2 - 0.5 - Math.floor(index / columns)) / KM_PER_DEGREE,
    lon: lon + ((index % columns) - columns / 2 + 0.5) * lonPerKm,
  }))
}

async function czechRain(center: Place, points: Place[]) {
  const middle = mapPoint(center.lat, center.lon)
  if (!isOnMap(middle)) return null
  const { observedAt, map } = await radarPicture.current()
  if (Date.now() - observedAt > MAX_RADAR_AGE_MS || map[middle.row * MAP.width + middle.col] === UNKNOWN) return null
  return Uint8Array.from(points, ({ lat, lon }) => {
    const point = mapPoint(lat, lon)
    const level = isOnMap(point) ? map[point.row * MAP.width + point.col] : 0
    return level >= ALOFT ? 0 : strength(dbzOf(level))
  })
}

async function worldRain(points: Place[]) {
  const { host, radar } = await libreWxrCatalog.current()
  const frame = radar.past.at(-1)
  if (Date.now() - frame.time * 1000 > MAX_RADAR_AGE_MS) return null
  const size = { width: RADAR_TILE_SIZE, height: RADAR_TILE_SIZE }
  const tiles = new Map<string, Promise<Uint8Array>>()
  const tile = (x: number, y: number) => {
    const path = `${RADAR_MAX_NATIVE_ZOOM}/${x}/${y}`
    const known = tiles.get(path) ?? fetch(`${host}${frame.path}/${RADAR_TILE_SIZE}/${path}/0/0_1.png`, { signal: AbortSignal.timeout(TILE_TIMEOUT_MS) })
      .then(async (response) => {
        if (!response.ok) throw new Error(`LibreWXR ${response.status}`)
        return decodeLevels(decodeAnyPng(new Uint8Array(await response.arrayBuffer()), size), 'raw')
      })
    tiles.set(path, known)
    return known
  }
  const world = 2 ** RADAR_MAX_NATIVE_ZOOM
  const levels = await Promise.all(points.map(async (point) => {
    const { x, y } = worldPixel(point, RADAR_MAX_NATIVE_ZOOM)
    const column = ((Math.floor(x / RADAR_TILE_SIZE) % world) + world) % world
    const picture = await tile(column, Math.floor(y / RADAR_TILE_SIZE))
    return picture[Math.floor(y % RADAR_TILE_SIZE) * RADAR_TILE_SIZE + (Math.floor(x) % RADAR_TILE_SIZE + RADAR_TILE_SIZE) % RADAR_TILE_SIZE]
  }))
  return Uint8Array.from(levels, (level) => (level === NO_DATA ? 0 : strength((level % FLAG) - DBZ_OFFSET)))
}

async function rainOver(center: Place, points: Place[]) {
  const czech = await czechRain(center, points).catch(() => null)
  if (czech) return { radar: 'ČHMÚ' as const, rain: czech }
  const world = await worldRain(points)
  return world && { radar: 'LibreWXR' as const, rain: world }
}

/** Only heavy showers strike. Everything else spares EUMETSAT, which limits how much one address may ask at a time. */
const STORMY = strength(36)

async function flashesNear({ lat, lon }: Place, rain: Uint8Array | undefined) {
  const { latMin, latMax, lonMin, lonMax } = LIGHTNING_AREA
  if (lat < latMin || lat > latMax || lon < lonMin || lon > lonMax || !rain) return null
  if (rain.every((value) => value < STORMY)) return false
  const { pictures, newestMs } = await lightning.current()
  if (Date.now() - newestMs > MAX_FLASH_AGE_MS) return null
  const lonKm = KM_PER_DEGREE * Math.cos((lat * Math.PI) / 180)
  return pictures
    .filter(({ startMs }) => Date.now() - startMs <= MAX_FLASH_AGE_MS)
    .some(({ flashes }) => flashes.some(([y, x]) => Math.hypot((y - lat) * KM_PER_DEGREE, (x - lon) * lonKm) <= FLASH_REACH_KM))
}

const packed = (values: Uint8Array | null | undefined) => (values ? Buffer.from(values).toString('base64') : null)

/** What the satellite, the radar and the lightning detector see over the place. Each part may be missing on its own. */
export async function heroSky(center: Place): Promise<HeroSky> {
  const points = gridPoints(center)
  const [clouds, rain] = await Promise.all([
    withoutLongWait(cloudsOver(center, points), WAIT_MS),
    withoutLongWait(rainOver(center, points), WAIT_MS),
  ])
  const flashes = await withoutLongWait(flashesNear(center, rain?.rain), WAIT_MS)
  return { clouds: packed(clouds), rain: packed(rain?.rain), flashes, radar: rain?.radar ?? null }
}
