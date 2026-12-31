import { DBZ_OFFSET, FLAG, NO_DATA, type RadarLevels } from './radarPixels'

/** A source's pixels and where they lie, in pixels of the world map at one zoom level. */
export type RadarGrid = { levels: RadarLevels; width: number; height: number; left: number; top: number; stepX: number; stepY: number }
/** The part of the world to draw, in the same pixels, and into how many columns and rows. */
export type RadarView = { left: number; top: number; width: number; height: number; columns: number; rows: number }

/** The filter extends edge pixels beyond its grid. A finite radar image ends in unknown coverage. */
export function withNoDataBorder(grid: RadarGrid): RadarGrid {
  const width = grid.width + 2
  const height = grid.height + 2
  const levels = new Uint8Array(width * height).fill(NO_DATA)
  for (let y = 0; y < grid.height; y++) {
    levels.set(grid.levels.subarray(y * grid.width, (y + 1) * grid.width), (y + 1) * width + 1)
  }
  return { ...grid, levels, width, height, left: grid.left - grid.stepX, top: grid.top - grid.stepY }
}

/** Source flags can mean different things. Crossfade the finished colours with premultiplied alpha. */
export function crossfade(target: Uint8ClampedArray, from: Uint8ClampedArray, to: Uint8ClampedArray, share: number) {
  if (share <= 0 || share >= 1) {
    target.set(share <= 0 ? from : to)
    return
  }
  for (let i = 0; i < target.length; i += 4) {
    const a = from[i + 3] * (1 - share)
    const b = to[i + 3] * share
    const mix = a + b > 0 ? b / (a + b) : 0
    target[i] = from[i] + (to[i] - from[i]) * mix
    target[i + 1] = from[i + 1] + (to[i + 1] - from[i + 1]) * mix
    target[i + 2] = from[i + 2] + (to[i + 2] - from[i + 2]) * mix
    target[i + 3] = a + b
  }
}

/** Of every drawn pixel: the share of rain around it, that rain's strength, how much of it is flagged, the share out of range. */
const WET = 0
const STRENGTH = 1
const FLAGGED = 2
const OUTSIDE = 3
const CHANNELS = 4
export type RadarField = { columns: number; rows: number; values: Float32Array }

/** ČHMÚ shows nothing weaker and LibreWXR starts even higher, so RainViewer's faint noise would be rain only there. */
const WEAKEST_LEVEL = 4 + DBZ_OFFSET
/** From this share of rain on a pixel begins to show, and from the other one it has its full colour. */
const EDGE = { from: 0.04, to: 0.5 }

type Kernel = { taps: number; indexes: Int32Array; weights: Float32Array }

/** Which source pixels make up each drawn one, and with what weight: a bell curve around its middle. */
function kernelOf(count: number, start: number, step: number, size: number, sigma: number): Kernel {
  const reach = Math.max(1, Math.ceil(2.5 * sigma))
  const taps = 2 * reach + 1
  const indexes = new Int32Array(count * taps)
  const weights = new Float32Array(count * taps)
  for (let index = 0; index < count; index += 1) {
    const middle = start + (index + 0.5) * step - 0.5
    const first = Math.round(middle) - reach
    let sum = 0
    for (let tap = 0; tap < taps; tap += 1) {
      const weight = Math.exp(-((first + tap - middle) ** 2) / (2 * sigma ** 2))
      // Rain goes on behind the edge of what is loaded; taking it for dry would draw a line there.
      indexes[index * taps + tap] = Math.min(size - 1, Math.max(0, first + tap))
      weights[index * taps + tap] = weight
      sum += weight
    }
    for (let tap = 0; tap < taps; tap += 1) weights[index * taps + tap] /= sum
  }
  return { taps, indexes, weights }
}

/**
 * The radar without its squares, equally smooth in every source: `sigma` is a distance on the map, not in the source's
 * own pixels. Rain and snow are averaged apart from their strength, since halfway between two levels may lie hail.
 */
export function smoothField(grid: RadarGrid, view: RadarView, sigma: number, reuse?: Float32Array): RadarField {
  const { levels, width, height } = grid
  const { columns, rows } = view
  const size = columns * rows * CHANNELS
  const values = reuse?.length === size ? reuse.fill(0) : new Float32Array(size)
  const across = kernelOf(columns, (view.left - grid.left) / grid.stepX, view.width / columns / grid.stepX, width, sigma / grid.stepX)
  const down = kernelOf(rows, (view.top - grid.top) / grid.stepY, view.height / rows / grid.stepY, height, sigma / grid.stepY)

  const lines = new Map<number, Float32Array | null>()
  /** One line of the source, already smoothed along it. Null when it is dry, as most are. */
  function lineOf(y: number) {
    const known = lines.get(y)
    if (known !== undefined) return known
    const source = levels.subarray(y * width, (y + 1) * width)
    const line = source.some((level) => level) ? new Float32Array(columns * CHANNELS) : null
    lines.set(y, line)
    if (!line) return null
    for (let column = 0; column < columns; column += 1) {
      const at = column * CHANNELS
      for (let tap = column * across.taps; tap < (column + 1) * across.taps; tap += 1) {
        const level = source[across.indexes[tap]]
        if (!level) continue
        const weight = across.weights[tap]
        if (level === NO_DATA) {
          line[at + OUTSIDE] += weight
          continue
        }
        const strength = level & (FLAG - 1)
        if (strength < WEAKEST_LEVEL) continue
        line[at + WET] += weight
        line[at + STRENGTH] += weight * strength
        if (level & FLAG) line[at + FLAGGED] += weight
      }
    }
    return line
  }

  for (let row = 0; row < rows; row += 1) {
    const start = row * columns * CHANNELS
    for (let tap = row * down.taps; tap < (row + 1) * down.taps; tap += 1) {
      const line = lineOf(down.indexes[tap])
      if (!line) continue
      const weight = down.weights[tap]
      for (let index = 0; index < line.length; index += 1) values[start + index] += line[index] * weight
    }
  }
  return { columns, rows, values }
}

/**
 * Colours a field, or a moment between two of them. The colour comes from the rain alone and its edge only fades, so a
 * storm gets no ring of light rain that nobody measured.
 */
export function paintField(target: Uint8ClampedArray, palette: Uint8Array, field: RadarField, before: RadarField | null = null, share = 1) {
  const { values } = field
  const old = before?.values ?? values
  const part = before ? share : 1
  for (let index = 0; index < values.length; index += CHANNELS) {
    const wet = old[index + WET] + (values[index + WET] - old[index + WET]) * part
    const outside = old[index + OUTSIDE] + (values[index + OUTSIDE] - old[index + OUTSIDE]) * part
    const outsideAlpha = palette[NO_DATA * 4 + 3] * outside
    if (wet > EDGE.from) {
      const strength = (old[index + STRENGTH] + (values[index + STRENGTH] - old[index + STRENGTH]) * part) / wet
      const flagged = Math.min(1, (old[index + FLAGGED] + (values[index + FLAGGED] - old[index + FLAGGED]) * part) / wet)
      const level = Math.min(FLAG - 2, Math.floor(strength))
      const rest = strength - level
      const reached = Math.min(1, (wet - EDGE.from) / (EDGE.to - EDGE.from))
      const opacity = reached * reached * (3 - 2 * reached)
      const at = (channel: number) => {
        const plain = palette[level * 4 + channel] * (1 - rest) + palette[(level + 1) * 4 + channel] * rest
        if (!flagged) return plain
        const marked = palette[(FLAG + level) * 4 + channel] * (1 - rest) + palette[(FLAG + level + 1) * 4 + channel] * rest
        return plain + (marked - plain) * flagged
      }
      const alpha = at(3) * opacity
      if (alpha > outsideAlpha) {
        target[index] = at(0)
        target[index + 1] = at(1)
        target[index + 2] = at(2)
        target[index + 3] = alpha
        continue
      }
    }
    target[index] = palette[NO_DATA * 4]
    target[index + 1] = palette[NO_DATA * 4 + 1]
    target[index + 2] = palette[NO_DATA * 4 + 2]
    target[index + 3] = outsideAlpha
  }
}
