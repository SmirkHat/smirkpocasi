import { inflateSync } from 'node:zlib'
import { DBZ_OFFSET, NO_DATA } from '../utils/radarPixels'

export const OPERA_BUCKET = 'https://s3.r1.cloud.eumetsat.int/openradar-24h'
const HEADER_SIZE = 16384
const PIXELS = 512 * 512

export function operaStamp(time: number) {
  return new Date(time).toISOString().replace(/[-:]/g, '').slice(0, 13)
}

export function operaPrefix(stamp: string) {
  return `${stamp.slice(0, 4)}/${stamp.slice(4, 6)}/${stamp.slice(6, 8)}/OPERA/COMP/`
}

export function operaTimes(xml: string, start: number, end: number) {
  const times: number[] = []
  // The key carries the end of the ten-minute maximum, whereas EDR indexes the start.
  for (const match of xml.matchAll(/<Key>\d{4}\/\d{2}\/\d{2}\/OPERA\/COMP\/OPERA@(\d{4})(\d\d)(\d\d)T(\d\d)(\d[05])@0@DBZH\.tiff<\/Key>/g)) {
    const [, year, month, day, hour, minute] = match
    const time = Date.UTC(+year, +month - 1, +day, +hour, +minute)
    if (time >= start && time <= end) times.push(time)
  }
  return times
}

// Only the little-endian, tiled, two-band Float32 COG published by OPERA CIRRUS.
export function operaRanges(header: DataView, level: number) {
  const short = (at: number) => header.getUint16(at, true)
  const long = (at: number) => header.getUint32(at, true)
  if (long(0) !== 0x002a4949) throw new Error('Bad TIFF signature')
  let directory = long(4)
  for (let i = 0; i < level; i++) directory = long(directory + 2 + short(directory) * 12)
  const entries = new Map<number, number>()
  for (let i = 0; i < short(directory); i++) {
    const at = directory + 2 + i * 12
    entries.set(short(at), at)
  }
  const tag = (id: number) => {
    const at = entries.get(id)
    if (!at) throw new Error('Missing TIFF tag')
    return at
  }
  const value = (id: number) => long(tag(id) + 8)
  const scale = 2 ** level
  if (
    value(256) !== 3800 / scale || value(257) !== 4400 / scale ||
    value(258) !== 0x00200020 || value(339) !== 0x00030003 ||
    value(259) !== 8 || value(277) !== 2 || value(284) !== 1 || value(317) !== 1 ||
    value(322) !== 512 || value(323) !== 512
  ) throw new Error('Unsupported OPERA grid')
  const count = Math.ceil(value(256) / 512) * Math.ceil(value(257) / 512)
  for (const id of [324, 325]) {
    if (short(tag(id) + 2) !== 4 || long(tag(id) + 4) !== count) throw new Error('Bad tile index')
  }
  return Array.from({ length: count }, (_, i) => ({
    offset: long(value(324) + i * 4),
    length: long(value(325) + i * 4),
  }))
}

export function operaLevels(compressed: Uint8Array) {
  const raw = inflateSync(compressed, { maxOutputLength: PIXELS * 8 })
  if (raw.length !== PIXELS * 8) throw new Error('Incomplete OPERA tile')
  const levels = new Uint8Array(PIXELS)
  for (let i = 0; i < PIXELS; i++) {
    // NaN means undetect. A zero quality score can be an advected echo and is still shown.
    const dbz = raw.readFloatLE(i * 8)
    levels[i] = Number.isNaN(dbz) ? 0 : dbz < -100 || dbz > 95 ? NO_DATA : Math.max(0, Math.round(dbz) + DBZ_OFFSET)
  }
  return levels
}

async function range(stamp: string, offset: number, length: number, version?: string) {
  const path = `${operaPrefix(stamp)}OPERA@${stamp}@0@DBZH.tiff`
  const last = offset + length - 1
  const response = await fetch(`${OPERA_BUCKET}/${path}`, {
    headers: { Range: `bytes=${offset}-${last}`, ...(version && { 'If-Match': version }) },
    signal: AbortSignal.timeout(4500),
  })
  if (response.status !== 206 || Number(response.headers.get('content-length')) !== length ||
      !response.headers.get('content-range')?.startsWith(`bytes ${offset}-${last}/`)) {
    await response.body?.cancel()
    throw new Error('Unexpected OPERA byte range')
  }
  return { bytes: await response.arrayBuffer(), version: response.headers.get('etag') }
}

// A frame can be replaced when delayed radars arrive. Never mix offsets and pixels of two versions.
const headers = new Map<string, { at: number; pending: ReturnType<typeof range> }>()
// Share concurrent reads on a self-hosted server without a CDN. Decoded tiles occupy at most 12 MiB.
const tiles = new Map<string, Promise<ReturnType<typeof operaLevels>>>()

export async function operaTile(stamp: string, level: number, index: number) {
  let entry = headers.get(stamp)
  if (!entry || Date.now() - entry.at > 60_000) {
    if (headers.size >= 32) headers.delete(headers.keys().next().value!)
    entry = { at: Date.now(), pending: range(stamp, 0, HEADER_SIZE) }
    headers.set(stamp, entry)
  }
  try {
    const { bytes, version } = await entry.pending
    const tile = operaRanges(new DataView(bytes), level)[index]
    if (!version || !tile || tile.length < 1 || tile.length > PIXELS * 9) throw new Error('Invalid OPERA tile')
    const key = `${version}/${level}/${index}`
    const cached = tiles.get(key)
    if (cached) return cached
    if (tiles.size >= 48) tiles.delete(tiles.keys().next().value!)
    const pending = range(stamp, tile.offset, tile.length, version)
      .then((data) => operaLevels(new Uint8Array(data.bytes)))
      .catch((error) => {
        tiles.delete(key)
        throw error
      })
    tiles.set(key, pending)
    return await pending
  } catch (error) {
    if (headers.get(stamp) === entry) headers.delete(stamp)
    throw error
  }
}
