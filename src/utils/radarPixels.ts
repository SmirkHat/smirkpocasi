import {
  CHMI_RADAR_ALOFT_COLORS,
  CHMI_RADAR_NO_DATA_COLOR,
  CHMI_RADAR_SOURCE_COLORS,
  UNIVERSAL_BLUE_RAIN_STOPS,
  UNIVERSAL_BLUE_SNOW_STOPS,
  colorForDbz,
  createRainviewerColorTable,
  estimateDbzFromChmi,
} from '../config/rainviewer'

/**
 * Every radar picture is kept as one byte per pixel in RainViewer's raw scale, whatever colours it came in:
 * 0 nothing, 1-127 rain of dBZ + 32, 129-254 the same with the top bit set, 255 outside the radars' range.
 * The top bit means snow in LibreWXR and RainViewer. ČHMÚ does not tell snow, but marks precipitation aloft.
 */
export type RadarLevels = Uint8Array
export type RadarEncoding = 'raw' | 'universalBlue' | 'chmi'

export const NO_DATA = 255
const FLAG = 128
const DBZ_OFFSET = 32
/** No precipitation reflects more. Raw values above are "nothing" (128) that the canvas nudged by a level or two. */
const MAX_RAW_RAIN = 75 + DBZ_OFFSET

/** 32-bit view of RGBA bytes, so that colours can be compared and written as one number on any machine. */
function packed(red: number, green: number, blue: number, alpha: number) {
  return new Uint32Array(new Uint8Array([red, green, blue, alpha]).buffer)[0]
}

function decodeRaw(rgba: Uint8ClampedArray): RadarLevels {
  const levels = new Uint8Array(rgba.length / 4)
  for (let index = 0, offset = 0; index < levels.length; index += 1, offset += 4) {
    if (rgba[offset + 3] < 128) continue
    // Grey is dBZ + 32. The average absorbs the 1-2 levels by which canvas colour management may split the channels.
    const value = Math.round((rgba[offset] + rgba[offset + 1] + rgba[offset + 2]) / 3)
    if (value > MAX_RAW_RAIN && value <= FLAG + 1) continue
    levels[index] = Math.min(value, NO_DATA - 1)
  }
  return levels
}

function decodeColors(
  rgba: Uint8ClampedArray,
  known: Map<number, number>,
  guess: (red: number, green: number, blue: number, alpha: number) => number,
): RadarLevels {
  const pixels = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length / 4)
  const levels = new Uint8Array(pixels.length)
  let lastPixel = 0
  let lastLevel = 0

  for (let index = 0; index < pixels.length; index += 1) {
    const pixel = pixels[index]
    if (pixel !== lastPixel) {
      let level = known.get(pixel)
      if (level === undefined) {
        const offset = index * 4
        level = guess(rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3])
        known.set(pixel, level)
      }
      lastPixel = pixel
      lastLevel = level
    }
    levels[index] = lastLevel
  }
  return levels
}

type SourceColor = { level: number; color: number[] }

function universalBlueColors(): SourceColor[] {
  const colors: SourceColor[] = []
  for (const [flag, stops] of [[0, UNIVERSAL_BLUE_RAIN_STOPS], [FLAG, UNIVERSAL_BLUE_SNOW_STOPS]] as const) {
    for (let dbz = stops[0][0]; dbz <= stops[stops.length - 1][0]; dbz += 1) {
      colors.push({ level: flag + dbz + DBZ_OFFSET, color: colorForDbz(stops, dbz) })
    }
  }
  return colors
}

function chmiColors(): SourceColor[] {
  const opaque = (flag: number) => ([dbz, ...color]: number[]) => ({ level: flag + dbz + DBZ_OFFSET, color: [...color, 255] })
  return [
    ...CHMI_RADAR_SOURCE_COLORS.map(opaque(0)),
    ...CHMI_RADAR_ALOFT_COLORS.map(opaque(FLAG)),
    { level: NO_DATA, color: [...CHMI_RADAR_NO_DATA_COLOR, 255] },
  ]
}

function lookupOf(colors: SourceColor[]) {
  const lookup = new Map<number, number>()
  // Above 65 dBZ several rows share a colour; the weakest one is the honest reading.
  for (const { level, color } of colors) {
    const key = packed(color[0], color[1], color[2], color[3])
    if (!lookup.has(key)) lookup.set(key, level)
  }
  return lookup
}

const UNIVERSAL_BLUE = universalBlueColors()
const universalBlueLevels = lookupOf(UNIVERSAL_BLUE)
const chmiLevels = lookupOf(chmiColors())

function nearestUniversalBlue(red: number, green: number, blue: number, alpha: number) {
  if (alpha < 8) return 0
  let closest = 0
  let closestDistance = Infinity
  for (const { level, color } of UNIVERSAL_BLUE) {
    const distance =
      (red - color[0]) ** 2 + (green - color[1]) ** 2 + (blue - color[2]) ** 2 + (alpha - color[3]) ** 2 * 0.25
    if (distance >= closestDistance) continue
    closest = level
    closestDistance = distance
  }
  return closest
}

function nearestChmi(red: number, green: number, blue: number, alpha: number) {
  if (alpha < 128) return 0
  const [grey] = CHMI_RADAR_NO_DATA_COLOR
  if (Math.max(Math.abs(red - grey), Math.abs(green - grey), Math.abs(blue - grey)) <= 4) return NO_DATA
  const estimate = estimateDbzFromChmi(red, green, blue)
  if (!estimate) return 0
  return estimate.dbz + DBZ_OFFSET + (estimate.exact ? 0 : FLAG)
}

export function decodeLevels(rgba: Uint8ClampedArray, encoding: RadarEncoding): RadarLevels {
  if (encoding === 'raw') return decodeRaw(rgba)
  return encoding === 'chmi'
    ? decodeColors(rgba, chmiLevels, nearestChmi)
    : decodeColors(rgba, universalBlueLevels, nearestUniversalBlue)
}

/** Faint enough not to pass for rain on the ground, visible enough to show where it may start. */
const ALOFT_OPACITY = 0.4
const NO_DATA_COLOR = [148, 163, 184, 58]

/** What each level looks like on the map: the same colours for the same intensity in every source. */
export function createPalette(encoding: RadarEncoding): Uint32Array {
  const table = createRainviewerColorTable()
  if (encoding === 'chmi') {
    for (let level = 1; level < FLAG; level += 1) {
      const rain = table.subarray(level * 4, level * 4 + 4)
      table.set([rain[0], rain[1], rain[2], rain[3] * ALOFT_OPACITY], (FLAG + level) * 4)
    }
  }
  table.set(NO_DATA_COLOR, NO_DATA * 4)
  return new Uint32Array(table.buffer)
}

type Size = { width: number; height: number }

/** Paints a picture into a pixel buffer at the given place; what falls outside is cut off. */
export function drawPicture(
  target: Uint32Array,
  area: Size,
  picture: Size & { levels: RadarLevels },
  palette: Uint32Array,
  left = 0,
  top = 0,
) {
  const { levels, width, height } = picture
  const fromX = Math.max(0, left)
  const toX = Math.min(area.width, width + left)
  const toY = Math.min(area.height, height + top)
  for (let y = Math.max(0, top); y < toY; y += 1) {
    const targetRow = y * area.width
    const sourceRow = (y - top) * width - left
    for (let x = fromX; x < toX; x += 1) target[targetRow + x] = palette[levels[sourceRow + x]]
  }
}

/** Snow is drawn on its own scale, so the legend has to explain it when there is some. */
export function hasSnow(levels: RadarLevels) {
  return levels.some((level) => level > FLAG + DBZ_OFFSET && level < NO_DATA)
}
