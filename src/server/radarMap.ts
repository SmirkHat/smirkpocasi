import { CHMI_RADAR_SOURCE_COLORS } from '../config/rainviewer'
import { CHMI_RADAR_BOUNDS } from '../utils/geo'
import { decodePalettePng } from './radarImage'

export type Point = { col: number; row: number }

const IMAGE = { width: 680, height: 460 }
/** The map inside the picture, one pixel per kilometre. Above and right of it are side views of the storms. */
export const MAP = { left: 0, top: 82, width: 598, height: 378 }

export const UNKNOWN = 255
const NO_DATA_GREY = 196
/** ČHMÚ paints reflectivity in classes of 4 dBZ: level 1 starts at 4 dBZ, level 2 at 8. */
export const CLASS_WIDTH_DBZ = 4
/** Echo that does not reach the ground keeps its level, raised by this. */
export const ALOFT = 16
/** Its colours are paler. Read off 252 pairs of pictures with and without the marking, for levels 1 to 11. */
const ALOFT_COLORS = [
  [139, 110, 168], [154, 141, 186], [177, 177, 208], [152, 175, 193], [137, 184, 137], [150, 192, 150], [171, 199, 162],
  [190, 200, 164], [201, 201, 166], [208, 199, 177], [208, 193, 177], [208, 188, 177], [208, 177, 177], [184, 137, 137],
]


function colorIndex(colors: number[][], [red, green, blue]: Uint8Array) {
  return colors.findIndex(([r, g, b]) => r === red && g === green && b === blue)
}

const LEVEL_COLORS = CHMI_RADAR_SOURCE_COLORS.map(([, ...rgb]) => rgb)

function paletteLevels(palette: Uint8Array) {
  const levels = new Uint8Array(256)
  const found = new Set<number>()
  for (let index = 0; index * 3 < palette.length; index += 1) {
    const color = palette.subarray(index * 3, index * 3 + 3)
    if (color.every((channel) => channel === NO_DATA_GREY)) levels[index] = UNKNOWN
    const aloft = colorIndex(ALOFT_COLORS, color)
    if (aloft >= 0) levels[index] = ALOFT + aloft + 1
    const level = colorIndex(LEVEL_COLORS, color)
    if (level < 0) continue
    levels[index] = level + 1
    found.add(level)
  }
  // Every picture carries the whole scale, dry ones too. Unknown colours would read as "no rain anywhere".
  if (found.size < LEVEL_COLORS.length) throw new Error('ČHMÚ changed the colours of its radar picture.')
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

export function dbzOf(level: number) {
  return (level % ALOFT) * CLASS_WIDTH_DBZ
}

function mercator(lat: number) {
  return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
}

export function mapPoint(lat: number, lon: number): Point {
  const { latMin, latMax, lonMin, lonMax } = CHMI_RADAR_BOUNDS
  const x = (lon - lonMin) / (lonMax - lonMin)
  const y = (mercator(latMax) - mercator(lat)) / (mercator(latMax) - mercator(latMin))
  return { col: Math.floor(x * IMAGE.width) - MAP.left, row: Math.floor(y * IMAGE.height) - MAP.top }
}

export function isMeasured(map: Uint8Array, { col, row }: Point) {
  const inside = col >= 0 && col < MAP.width && row >= 0 && row < MAP.height
  return inside && map[row * MAP.width + col] !== UNKNOWN
}

/** Mean of `value` over the measured pixels within `radiusKm` (a square). */
export function meanAround(map: Uint8Array, { col, row }: Point, radiusKm: number, value: (level: number) => number) {
  let measured = 0
  let sum = 0
  for (let y = Math.max(0, row - radiusKm); y <= Math.min(MAP.height - 1, row + radiusKm); y += 1) {
    for (let x = Math.max(0, col - radiusKm); x <= Math.min(MAP.width - 1, col + radiusKm); x += 1) {
      const level = map[y * MAP.width + x]
      if (level === UNKNOWN) continue
      measured += 1
      sum += value(level)
    }
  }
  return measured ? sum / measured : 0
}
