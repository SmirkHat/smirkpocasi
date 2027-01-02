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

/** Undoes the PNG row filters. `step` is the distance to the pixel on the left in bytes. */
function unfilter(raw: Uint8Array, rowBytes: number, height: number, step: number) {
  const pixels = new Uint8Array(rowBytes * height)
  let above: Uint8Array = new Uint8Array(rowBytes)
  for (let row = 0; row < height; row += 1) {
    const start = row * (rowBytes + 1)
    const filter = raw[start]
    const line = pixels.subarray(row * rowBytes, (row + 1) * rowBytes)
    for (let x = 0; x < rowBytes; x += 1) {
      const left = x >= step ? line[x - step] : 0
      let predicted = 0
      if (filter === 1) predicted = left
      else if (filter === 2) predicted = above[x]
      else if (filter === 3) predicted = (left + above[x]) >> 1
      else if (filter === 4) predicted = paeth(left, above[x], x >= step ? above[x - step] : 0)
      line[x] = (raw[start + 1 + x] + predicted) & 255
    }
    above = line
  }
  return pixels
}

type Size = { width: number; height: number }

const PALETTE_COLOR = 3
const RGBA_COLOR = 6

/**
 * Decodes a non-interlaced PNG with 8 bits per channel.
 * The size has to be known: a megabyte of PNG can unpack to a gigabyte.
 */
function decodePng(file: Uint8Array, { width, height }: Size, colorType: number, bytesPerPixel: number) {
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
      if (body[8] !== 8 || body[9] !== colorType || body[12] !== 0) throw new Error('Unexpected kind of PNG.')
    }
    if (type === 'PLTE') palette = body
    if (type === 'IDAT') data.push(body)
    at += length + 12
  }
  const rowBytes = width * bytesPerPixel
  const size = (rowBytes + 1) * height
  const raw = inflateSync(Buffer.concat(data), { maxOutputLength: size })
  if (raw.length !== size) throw new Error('Damaged PNG.')
  return { palette, pixels: unfilter(raw, rowBytes, height, bytesPerPixel) }
}

/** The only kind ČHMÚ publishes. Returns palette indexes. */
export function decodePalettePng(file: Uint8Array, size: Size) {
  return decodePng(file, size, PALETTE_COLOR, 1)
}

/** Four bytes per pixel, as EUMETSAT's map server sends them. */
export function decodeRgbaPng(file: Uint8Array, size: Size) {
  return decodePng(file, size, RGBA_COLOR, 4).pixels
}

/** Samples per pixel by PNG colour type: grey, RGB, palette, grey with alpha, RGBA. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/** RGBA of any non-interlaced PNG up to 8 bits. Map servers pick the kind by how many colours a picture happens to have. */
export function decodeAnyPng(file: Uint8Array, { width, height }: Size) {
  const bytes = Buffer.from(file.buffer, file.byteOffset, file.byteLength)
  const chunks = new Map<string, Buffer[]>()
  for (let at = 8; at + 8 <= bytes.length; at += bytes.readUInt32BE(at) + 12) {
    const type = bytes.toString('latin1', at + 4, at + 8)
    chunks.set(type, [...(chunks.get(type) ?? []), bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at))])
  }
  const [header] = chunks.get('IHDR') ?? []
  if (header?.readUInt32BE(0) !== width || header.readUInt32BE(4) !== height) throw new Error('Unexpected size of PNG.')
  const [depth, colorType] = [header[8], header[9]]
  const channels = CHANNELS[colorType]
  if (!channels || depth > 8 || (depth < 8 && channels > 1) || header[12] !== 0) throw new Error('Unexpected kind of PNG.')

  const rowBytes = Math.ceil((width * channels * depth) / 8)
  const size = (rowBytes + 1) * height
  const raw = inflateSync(Buffer.concat(chunks.get('IDAT') ?? []), { maxOutputLength: size })
  if (raw.length !== size) throw new Error('Damaged PNG.')
  const samples = unfilter(raw, rowBytes, height, channels)
  const palette = chunks.get('PLTE')?.[0]
  const paletteAlpha = colorType === PALETTE_COLOR ? chunks.get('tRNS')?.[0] : undefined
  const highest = 2 ** depth - 1

  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const column = pixel % width
    const start = Math.floor(pixel / width) * rowBytes
    if (colorType === 2 || colorType === 6) {
      for (let channel = 0; channel < 3; channel += 1) rgba[pixel * 4 + channel] = samples[start + column * channels + channel]
      rgba[pixel * 4 + 3] = colorType === 6 ? samples[start + column * 4 + 3] : 255
      continue
    }
    const bit = column * channels * depth
    const value = (samples[start + (bit >> 3)] >> (8 - depth - (bit & 7))) & highest
    if (palette) rgba.set(palette.subarray(value * 3, value * 3 + 3), pixel * 4)
    else rgba.fill((value * 255) / highest, pixel * 4, pixel * 4 + 3)
    rgba[pixel * 4 + 3] = paletteAlpha?.[value] ?? (colorType === 4 ? samples[start + column * 2 + 1] : 255)
  }
  return rgba
}
