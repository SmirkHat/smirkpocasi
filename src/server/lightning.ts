import { LIGHTNING_AREA, LIGHTNING_PICTURE_MS, type Lightning, type LightningPicture } from '../config/lightning'
import { createDataset } from './dataset'
import { decodeRgbaPng } from './radarImage'

/**
 * Lightning seen by the Meteosat Lightning Imager: "Accumulated Flash Area", the number of flashes that lit each pixel
 * within five minutes. EUMETSAT serves it as coloured pictures, free under CC BY 4.0.
 */
const BASE = 'https://view.eumetsat.int/geoserver/mtg_fd/li_afa/ows'
const MINUTE_MS = 60 * 1000
/** On 25 December 31 pictures came 9.0 to 11.7 minutes after their start. Before that the server sends the previous one. */
const PUBLISHED_AFTER_MS = 10 * MINUTE_MS
const KEPT_PICTURES = 12
/** Without a picture from the last half hour the source is out of order. */
const MAX_AGE_MS = 30 * MINUTE_MS
/** EUMETSAT lets one address have 8 requests running. */
const MAX_PARALLEL = 4
const PICTURE_TIMEOUT_MS = 6000
/** The first visitor in a while waits for the hour before the newest picture. Usually it takes 1 to 1.5 seconds. */
const HISTORY_WAIT_MS = 4000

const { latMin, latMax, lonMin, lonMax } = LIGHTNING_AREA
const PIXEL_DEGREES = 0.03
/** About the satellite's own pixels, 2 x 3.5 km here. */
const SIZE = { width: Math.round((lonMax - lonMin) / PIXEL_DEGREES), height: Math.round((latMax - latMin) / PIXEL_DEGREES) }

/** EUMETSAT's colours for 1, 2, 3 ... 20 and more flashes. */
const COUNT_COLORS = [
  [254, 249, 189], [254, 243, 173], [255, 236, 158], [254, 229, 143], [254, 222, 128], [254, 213, 113], [254, 200, 98],
  [254, 186, 83], [254, 173, 73], [254, 160, 66], [253, 147, 62], [253, 130, 54], [253, 110, 47], [252, 86, 42], [246, 68, 38],
  [237, 51, 33], [228, 30, 29], [212, 16, 33], [195, 6, 36], [177, 1, 38],
]
/** The server blends neighbouring pixels, which moved 1.4 % of them off the scale. Many more would mean another scale. */
const COLOR_TOLERANCE = 14
const MAX_SHARE_OFF_SCALE = 0.3

const EARTH_RADIUS_KM = 6371
const SATELLITE_DISTANCE = 42164 / EARTH_RADIUS_KM
/**
 * The satellite stands over the equator at 0° and sees the lit cloud top, not the ground under it, so over Czechia
 * everything appears about 14 km too far north-north-east. This height puts the flashes of 17 storm days in 2026 onto
 * the strongest radar echoes.
 */
const LIT_HEIGHT_KM = 8.6

type Place = [lat: number, lon: number]

/** The place on the ground under a light that the satellite sees at `lat`, `lon`. */
export function groundUnder(lat: number, lon: number): Place {
  const [phi, lambda] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180]
  const seen = [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)]
  const toSatellite = [SATELLITE_DISTANCE - seen[0], -seen[1], -seen[2]]
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  // How far along the line of sight it rises to the height of the light.
  const [a, b] = [dot(toSatellite, toSatellite), dot(seen, toSatellite)]
  const c = 1 - (1 + LIT_HEIGHT_KM / EARTH_RADIUS_KM) ** 2
  const along = (Math.sqrt(b * b - a * c) - b) / a
  const light = seen.map((value, axis) => value + along * toSatellite[axis])
  return [
    (Math.atan2(light[2], Math.hypot(light[0], light[1])) * 180) / Math.PI,
    (Math.atan2(light[1], light[0]) * 180) / Math.PI,
  ]
}

function readCounts(file: Uint8Array) {
  const rgba = decodeRgbaPng(file, SIZE)
  const counts = new Uint8Array(SIZE.width * SIZE.height)
  const known = new Map<number, { count: number; isOnScale: boolean }>()
  let lit = 0
  let offScale = 0
  for (let pixel = 0; pixel < counts.length; pixel += 1) {
    const [red, green, blue, alpha] = rgba.subarray(pixel * 4, pixel * 4 + 4)
    if (alpha === 0) continue
    const color = (red << 16) | (green << 8) | blue
    if (!known.has(color)) {
      const distances = COUNT_COLORS.map(([r, g, b]) => Math.hypot(red - r, green - g, blue - b))
      const closest = Math.min(...distances)
      known.set(color, { count: distances.indexOf(closest) + 1, isOnScale: closest <= COLOR_TOLERANCE })
    }
    const { count, isOnScale } = known.get(color)
    counts[pixel] = count
    lit += 1
    if (!isOnScale) offScale += 1
  }
  if (offScale > lit * MAX_SHARE_OFF_SCALE) throw new Error('EUMETSAT changed the colours of its lightning picture.')
  return counts
}

/** One flash lights an area of tens of kilometres. Its middle says more about where it struck than its edge. */
const MIDDLE_REACH = { columns: 4, rows: 2 }
/** Closer middles would be drawn over each other. */
const MIDDLE_DISTANCE_KM = 12
const KM_PER_ROW = PIXEL_DEGREES * 111.3

/** The flashes counted around a pixel, and the point they balance on. */
function balanceAround(counts: Uint8Array, column: number, row: number) {
  let weight = 0
  let columns = 0
  let rows = 0
  for (let y = Math.max(0, row - MIDDLE_REACH.rows); y <= Math.min(SIZE.height - 1, row + MIDDLE_REACH.rows); y += 1) {
    for (let x = Math.max(0, column - MIDDLE_REACH.columns); x <= Math.min(SIZE.width - 1, column + MIDDLE_REACH.columns); x += 1) {
      const count = counts[y * SIZE.width + x]
      weight += count
      columns += count * x
      rows += count * y
    }
  }
  return { weight, column: columns / weight, row: rows / weight }
}

/** The places with the most flashes, strongest first, such that every lit pixel has one nearby. */
export function flashMiddles(counts: Uint8Array): Place[] {
  const lit: { column: number; row: number; weight: number }[] = []
  counts.forEach((count, pixel) => {
    if (count) lit.push(balanceAround(counts, pixel % SIZE.width, Math.floor(pixel / SIZE.width)))
  })
  lit.sort((a, b) => b.weight - a.weight)

  const middles: { column: number; row: number }[] = []
  for (const { column, row } of lit) {
    const kmPerColumn = KM_PER_ROW * Math.cos(((latMax - row * PIXEL_DEGREES) * Math.PI) / 180)
    const isNew = middles.every((middle) => Math.hypot((middle.column - column) * kmPerColumn, (middle.row - row) * KM_PER_ROW) > MIDDLE_DISTANCE_KM)
    if (isNew) middles.push({ column, row })
  }
  return middles.map(({ column, row }) => groundUnder(latMax - (row + 0.5) * PIXEL_DEGREES, lonMin + (column + 0.5) * PIXEL_DEGREES))
}

export function readPicture(file: Uint8Array): Place[] {
  return flashMiddles(readCounts(file)).map(([lat, lon]) => [Number(lat.toFixed(2)), Number(lon.toFixed(2))])
}

/** The picture that starts at the time or, as the server puts it, the nearest one. Null when there is none near it. */
async function fetchPicture(startMs: number, signal: AbortSignal): Promise<LightningPicture | null> {
  const query = new URLSearchParams({
    service: 'WMS',
    version: '1.3.0',
    request: 'GetMap',
    layers: 'li_afa',
    styles: '',
    crs: 'CRS:84',
    bbox: [lonMin, latMin, lonMax, latMax].join(','),
    width: String(SIZE.width),
    height: String(SIZE.height),
    format: 'image/png',
    transparent: 'true',
    // Without milliseconds, or the server leaves out which picture it sent when it is exactly the wanted one.
    time: new Date(startMs).toISOString().replace('.000Z', 'Z'),
  })
  const response = await fetch(`${BASE}?${query}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(PICTURE_TIMEOUT_MS)]) })
  if (!response.ok) throw new Error(`EUMETSAT ${response.status}`)
  const body = new Uint8Array(await response.arrayBuffer())
  // Errors come with status 200, as XML.
  if (!response.headers.get('content-type')?.startsWith('image/png')) return null
  const sentMs = Date.parse(response.headers.get('warning')?.match(/time=(\S+)/)?.[1] ?? '')
  if (!Number.isFinite(sentMs)) throw new Error('EUMETSAT does not say which picture it sent.')
  return { startMs: sentMs, flashes: readPicture(body) }
}

async function fetchNewest(signal: AbortSignal) {
  const expectedMs = Math.floor((Date.now() - PUBLISHED_AFTER_MS) / LIGHTNING_PICTURE_MS) * LIGHTNING_PICTURE_MS
  for (const lateMs of [0, 10 * MINUTE_MS, 15 * MINUTE_MS]) {
    const picture = await fetchPicture(expectedMs - lateMs, signal)
    if (picture && Date.now() - picture.startMs <= MAX_AGE_MS) return picture
  }
  throw new Error('EUMETSAT has no lightning picture from the last half hour.')
}

const pictures = new Map<number, LightningPicture>()

/** Four at a time. What arrives is kept even if the visitor who asked has been answered or has given up by then. */
async function fetchMissing(starts: number[], signal: AbortSignal) {
  const missing = starts.filter((startMs) => !pictures.has(startMs))
  const worker = async () => {
    for (let startMs = missing.shift(); startMs !== undefined; startMs = missing.shift()) {
      // A gap is not worth losing the rest of the hour; the next load tries again.
      const picture = await fetchPicture(startMs, signal).catch(() => null)
      if (picture?.startMs === startMs) pictures.set(startMs, picture)
    }
  }
  await Promise.all(Array.from({ length: MAX_PARALLEL }, worker))
}

async function loadLightning(_previous: Lightning | null, signal: AbortSignal): Promise<Lightning> {
  const newest = await fetchNewest(signal)
  pictures.set(newest.startMs, newest)
  const starts = Array.from({ length: KEPT_PICTURES }, (_, index) => newest.startMs - index * LIGHTNING_PICTURE_MS)
  for (const startMs of pictures.keys()) if (startMs < starts.at(-1)) pictures.delete(startMs)

  await Promise.race([fetchMissing(starts, signal), new Promise((resolve) => setTimeout(resolve, HISTORY_WAIT_MS))])
  return {
    newestMs: newest.startMs,
    pictures: starts.toReversed().flatMap((startMs) => pictures.get(startMs) ?? []).filter(({ flashes }) => flashes.length),
    gaps: starts.filter((startMs) => !pictures.has(startMs)),
  }
}

/** Loaded only when somebody looks at the radar. Not part of the health check: most days of the year have no lightning. */
export const lightning = createDataset({
  ttlMs: 2 * LIGHTNING_PICTURE_MS,
  // While pictures are missing there is something to ask for at once, which means once a minute.
  renewsAt: ({ newestMs, gaps }) => newestMs + PUBLISHED_AFTER_MS + (gaps.length ? 0 : LIGHTNING_PICTURE_MS + MINUTE_MS),
  keepOnErrorMs: 10 * MINUTE_MS,
  load: loadLightning,
})
