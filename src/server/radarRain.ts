import { CHMI_RADAR_SOURCE_COLORS } from '../config/rainviewer'
import { CHMI_RADAR_BOUNDS } from '../utils/geo'
import { createDataset } from './dataset'
import { decodePalettePng } from './radarImage'

const BASE = 'https://opendata.chmi.cz/meteorology/weather/radar/composite/'
const MINUTE_MS = 60_000
const PICTURE_INTERVAL_MS = 5 * MINUTE_MS
/** ČHMÚ publishes a picture within about a minute, so one older than this means an outage. */
const MAX_PICTURE_AGE_MS = 20 * MINUTE_MS
/** Radar only improves the page. Without a picture in memory a visitor waits no longer than for the other sources. */
const MAX_WAIT_MS = 1000

const IMAGE = { width: 680, height: 460 }
/** The map inside the picture, one pixel per kilometre. Above and right of it are side views of the storms. */
const MAP = { left: 0, top: 82, width: 598, height: 378 }

const UNKNOWN = 255
const NO_DATA_GREY = 196

// ČHMÚ paints reflectivity in classes of 4 dBZ: level 1 starts at 4 dBZ, level 2 at 8. Against 255 gauges in
// December 2026 a ten-minute-old picture with this rule was right in 77 % of its rain and found 74 % of it.
const RAIN_LEVEL = 2
const RAIN_RADIUS_KM = 3
const RAIN_SHARE = 0.5

type RadarPicture = { observedAt: number; map: Uint8Array }
type Point = { col: number; row: number }

function stamp(time: number) {
  const digits = new Date(time).toISOString().replace(/\D/g, '')
  return `${digits.slice(0, 8)}.${digits.slice(8, 12)}`
}

/** The faded colours of echo that does not reach the ground stay at level 0. */
function paletteLevels(palette: Uint8Array) {
  const levels = new Uint8Array(256)
  const found = new Set<number>()
  for (let index = 0; index * 3 < palette.length; index += 1) {
    const [red, green, blue] = palette.subarray(index * 3, index * 3 + 3)
    if (red === NO_DATA_GREY && green === NO_DATA_GREY && blue === NO_DATA_GREY) levels[index] = UNKNOWN
    const color = CHMI_RADAR_SOURCE_COLORS.findIndex(([, r, g, b]) => r === red && g === green && b === blue)
    if (color < 0) continue
    levels[index] = color + 1
    found.add(color)
  }
  // Every picture carries the whole scale, dry ones too. Unknown colours would read as "no rain anywhere".
  if (found.size < CHMI_RADAR_SOURCE_COLORS.length) throw new Error('ČHMÚ changed the colours of its radar picture.')
  return levels
}

/** Cuts the map out of a ČHMÚ picture and turns its colours into echo levels. */
export function readRadarMap(file: Uint8Array) {
  const { width, height, palette, pixels } = decodePalettePng(file)
  if (width !== IMAGE.width || height !== IMAGE.height) throw new Error('ČHMÚ changed the size of its radar picture.')
  const levels = paletteLevels(palette)
  const map = new Uint8Array(MAP.width * MAP.height)
  for (let row = 0; row < MAP.height; row += 1) {
    const source = (row + MAP.top) * width + MAP.left
    for (let col = 0; col < MAP.width; col += 1) map[row * MAP.width + col] = levels[pixels[source + col]]
  }
  return map
}

async function download(path: string, signal: AbortSignal) {
  const response = await fetch(`${BASE}${path}`, { signal })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`ČHMÚ radar ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

/** File names follow the clock, so the newest one is asked for directly instead of reading a list of 2,300 files. */
async function loadNewest(previous: RadarPicture | null, signal: AbortSignal): Promise<RadarPicture> {
  const newest = Math.floor(Date.now() / PICTURE_INTERVAL_MS) * PICTURE_INTERVAL_MS
  for (let observedAt = newest; observedAt >= newest - MAX_PICTURE_AGE_MS; observedAt -= PICTURE_INTERVAL_MS) {
    if (previous?.observedAt === observedAt) return previous
    const file = await download(`maxz/png_masked/pacz2gmaps3.z_max3d.${stamp(observedAt)}.0.png`, signal)
    if (file) return { observedAt, map: readRadarMap(file) }
  }
  throw new Error('ČHMÚ has not published a radar picture for 20 minutes.')
}

export const radarPicture = createDataset({ ttlMs: MINUTE_MS, keepOnErrorMs: MAX_PICTURE_AGE_MS, load: loadNewest })

/** The newest picture that is young enough, or null. Never rejects. */
async function usablePicture() {
  let timer: ReturnType<typeof setTimeout> | undefined
  const patience = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, MAX_WAIT_MS, null)
  })
  const picture = await Promise.race([radarPicture.current().catch(() => null), patience])
  clearTimeout(timer)
  return picture && Date.now() - picture.observedAt <= MAX_PICTURE_AGE_MS ? picture : null
}

function mercator(lat: number) {
  return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
}

function mapPoint(lat: number, lon: number): Point {
  const { latMin, latMax, lonMin, lonMax } = CHMI_RADAR_BOUNDS
  const x = (lon - lonMin) / (lonMax - lonMin)
  const y = (mercator(latMax) - mercator(lat)) / (mercator(latMax) - mercator(latMin))
  return { col: Math.floor(x * IMAGE.width) - MAP.left, row: Math.floor(y * IMAGE.height) - MAP.top }
}

function isMeasured(map: Uint8Array, { col, row }: Point) {
  const inside = col >= 0 && col < MAP.width && row >= 0 && row < MAP.height
  return inside && map[row * MAP.width + col] !== UNKNOWN
}

/** Share of the measured pixels within `radiusKm` (a square) that reach `level`. */
function echoShare(map: Uint8Array, { col, row }: Point, radiusKm: number, level: number) {
  let measured = 0
  let reached = 0
  for (let y = Math.max(0, row - radiusKm); y <= Math.min(MAP.height - 1, row + radiusKm); y += 1) {
    for (let x = Math.max(0, col - radiusKm); x <= Math.min(MAP.width - 1, col + radiusKm); x += 1) {
      const value = map[y * MAP.width + x]
      if (value === UNKNOWN) continue
      measured += 1
      if (value >= level) reached += 1
    }
  }
  return measured ? reached / measured : 0
}

/**
 * Whether the newest ČHMÚ radar picture shows rain at the place. Null when the place is outside the picture or
 * there is no usable one, which is not the same as dry.
 */
export async function radarRainNow(lat: number, lon: number): Promise<{ observedAt: string; raining: boolean } | null> {
  const picture = await usablePicture()
  if (!picture) return null
  const point = mapPoint(lat, lon)
  if (!isMeasured(picture.map, point)) return null
  return {
    observedAt: new Date(picture.observedAt).toISOString(),
    raining: echoShare(picture.map, point, RAIN_RADIUS_KM, RAIN_LEVEL) >= RAIN_SHARE,
  }
}
