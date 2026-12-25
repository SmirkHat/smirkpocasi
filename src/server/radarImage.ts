import { inflateSync } from 'node:zlib'

const TAR_BLOCK = 512

/** File contents by base name. ČHMÚ packs the six pictures of one forecast into a plain tar. */
export function readTar(archive: Uint8Array) {
  const files = new Map<string, Uint8Array>()
  const text = (from: number, to: number) => {
    const bytes = archive.subarray(from, to)
    const end = bytes.indexOf(0)
    return Buffer.from(end < 0 ? bytes : bytes.subarray(0, end)).toString('latin1').trim()
  }
  let at = 0
  while (at + TAR_BLOCK <= archive.length) {
    const name = text(at, at + 100)
    if (!name) break
    const size = Number.parseInt(text(at + 124, at + 136), 8) || 0
    const start = at + TAR_BLOCK
    if (size < 0 || start + size > archive.length) throw new Error('Damaged tar.')
    if (size > 0) files.set(name.split('/').at(-1)!, archive.subarray(start, start + size))
    at = start + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK
  }
  return files
}

function paeth(left: number, up: number, upLeft: number) {
  const guess = left + up - upLeft
  const toLeft = Math.abs(guess - left)
  const toUp = Math.abs(guess - up)
  const toUpLeft = Math.abs(guess - upLeft)
  if (toLeft <= toUp && toLeft <= toUpLeft) return left
  return toUp <= toUpLeft ? up : upLeft
}

/** Undoes the PNG row filters for one byte per pixel. */
function unfilter(raw: Uint8Array, width: number, height: number) {
  const pixels = new Uint8Array(width * height)
  let above: Uint8Array = new Uint8Array(width)
  for (let row = 0; row < height; row += 1) {
    const start = row * (width + 1)
    const filter = raw[start]
    const line = pixels.subarray(row * width, (row + 1) * width)
    let left = 0
    for (let x = 0; x < width; x += 1) {
      let predicted = 0
      if (filter === 1) predicted = left
      else if (filter === 2) predicted = above[x]
      else if (filter === 3) predicted = (left + above[x]) >> 1
      else if (filter === 4) predicted = paeth(left, above[x], x > 0 ? above[x - 1] : 0)
      left = (raw[start + 1 + x] + predicted) & 255
      line[x] = left
    }
    above = line
  }
  return pixels
}

/**
 * Decodes a non-interlaced PNG with an 8-bit palette, the only kind ČHMÚ publishes. Returns palette indexes.
 * The size has to be known: a megabyte of PNG can unpack to a gigabyte.
 */
export function decodePalettePng(file: Uint8Array, { width, height }: { width: number; height: number }) {
  const bytes = Buffer.from(file.buffer, file.byteOffset, file.byteLength)
  const data: Buffer[] = []
  let palette: Uint8Array = new Uint8Array()
  let at = 8
  while (at + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(at)
    const type = bytes.toString('latin1', at + 4, at + 8)
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      if (body.readUInt32BE(0) !== width || body.readUInt32BE(4) !== height) throw new Error('Unexpected size of PNG.')
      if (body[8] !== 8 || body[9] !== 3 || body[12] !== 0) throw new Error('Unexpected kind of PNG.')
    }
    if (type === 'PLTE') palette = body
    if (type === 'IDAT') data.push(body)
    at += length + 12
  }
  const size = (width + 1) * height
  const raw = inflateSync(Buffer.concat(data), { maxOutputLength: size })
  if (raw.length !== size) throw new Error('Damaged PNG.')
  return { palette, pixels: unfilter(raw, width, height) }
}
