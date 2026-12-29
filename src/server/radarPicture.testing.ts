import { deflateSync } from 'node:zlib'
import { CHMI_RADAR_SOURCE_COLORS } from '../config/rainviewer'

const FADED = [139, 110, 168]
const GREY = [196, 196, 196]
/** 8 dBZ above the ground, the faintest there that could be rain. */
const FADED_RAIN = [154, 141, 186]
export const FADED_INDEX = CHMI_RADAR_SOURCE_COLORS.length + 1
export const GREY_INDEX = CHMI_RADAR_SOURCE_COLORS.length + 2
export const FADED_RAIN_INDEX = CHMI_RADAR_SOURCE_COLORS.length + 3
/** Index 0 is background, 1 to 15 are the echo levels. */
const PALETTE = [[0, 0, 0], ...CHMI_RADAR_SOURCE_COLORS.map(([, ...rgb]) => rgb), FADED, GREY, FADED_RAIN]

function chunk(type: string, body: Buffer) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length, 0)
  head.write(type, 4, 'latin1')
  return Buffer.concat([head, body, Buffer.alloc(4)])
}

function predict(filter: number, left: number, up: number, upLeft: number) {
  if (filter === 1) return left
  if (filter === 2) return up
  if (filter === 3) return (left + up) >> 1
  if (filter !== 4) return 0
  const guess = left + up - upLeft
  const [a, b, c] = [left, up, upLeft].map((value) => Math.abs(guess - value))
  if (a <= b && a <= c) return left
  return b <= c ? up : upLeft
}

type Size = { width: number; height: number }

/** `at` gives the bytes of a pixel; rows take turns in using the five PNG filters. */
function png(at: (col: number, row: number) => number[], { width, height }: Size, colorType: number, extra: Buffer[] = []) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, colorType, 0, 0, 0], 8)
  const step = at(0, 0).length
  const pixel = (col: number, row: number, channel: number) => (col < 0 || row < 0 ? 0 : at(col, row)[channel])
  const rowBytes = width * step + 1
  const raw = Buffer.alloc(rowBytes * height)
  for (let row = 0; row < height; row += 1) {
    const filter = row % 5
    raw[row * rowBytes] = filter
    for (let col = 0; col < width; col += 1) {
      for (let channel = 0; channel < step; channel += 1) {
        const predicted = predict(filter, pixel(col - 1, row, channel), pixel(col, row - 1, channel), pixel(col - 1, row - 1, channel))
        raw[row * rowBytes + 1 + col * step + channel] = (at(col, row)[channel] - predicted) & 255
      }
    }
  }
  return Buffer.concat([
    Buffer.alloc(8),
    chunk('IHDR', header),
    ...extra,
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** A PNG like ČHMÚ's. `at` gives the palette index of a pixel. */
export function palettePng(at: (col: number, row: number) => number, { width = 680, height = 460, palette = PALETTE } = {}) {
  return png((col, row) => [at(col, row)], { width, height }, 3, [chunk('PLTE', Buffer.from(palette.flat()))])
}

/** A PNG like EUMETSAT's. `at` gives red, green, blue and alpha of a pixel. */
export function rgbaPng(at: (col: number, row: number) => number[], size: Size) {
  return png(at, size, 6)
}

/** A plain tar like the one ČHMÚ packs a forecast into. */
export function tar(files: Record<string, Buffer>) {
  const blocks = Object.entries(files).flatMap(([name, body]) => {
    const header = Buffer.alloc(512)
    header.write(name, 0, 'latin1')
    header.write(body.length.toString(8).padStart(11, '0'), 124, 'latin1')
    return [header, body, Buffer.alloc((512 - (body.length % 512)) % 512)]
  })
  return Buffer.concat([...blocks, Buffer.alloc(1024)])
}
