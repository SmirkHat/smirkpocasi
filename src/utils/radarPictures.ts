import { RADAR_TILE_SIZE } from '../config/radar'
import { CHMI_RADAR_IMAGE } from './geo'
import { decodeLevels, hasSnow, type RadarEncoding, type RadarLevels } from './radarPixels'

export type PictureRequest = { url: string; encoding: RadarEncoding; operaTile?: number }
export type RadarPicture = { levels: RadarLevels; width: number; height: number; snow: boolean }

/** Eight at a time fill two hours of radar in seconds without flooding a free server or the phone's connection. */
const MAX_PRELOADS = 8
const TIMEOUT_MS = 12_000
const RETRY_AFTER_MS = 30_000
/** Decoded pictures take 64 kB per tile and 226 kB per ČHMÚ image. */
const MAX_MEMORY_BYTES = 24 * 1024 * 1024
/** Two hours of a phone's view. A large screen zoomed out needs dozens of tiles per frame and gets a few frames ahead. */
const MAX_WANTED_AHEAD = 96

/** Shared by the preview and the full map, so opening the radar does not load the same pictures again. */
const pictures = new Map<string, RadarPicture>()
const failedAt = new Map<string, number>()
let memoryBytes = 0

export function pictureOf(url: string) {
  return pictures.get(url)
}

function hasFailed(url: string) {
  return Date.now() - (failedAt.get(url) ?? Number.NEGATIVE_INFINITY) < RETRY_AFTER_MS
}

/** Pictures the map still wants stay, or they would be loaded again and push each other out for ever. */
function remember(url: string, picture: RadarPicture, wanted: Set<string>) {
  pictures.set(url, picture)
  memoryBytes += picture.levels.byteLength
  for (const [oldest, { levels }] of pictures) {
    if (memoryBytes <= MAX_MEMORY_BYTES) break
    if (wanted.has(oldest)) continue
    pictures.delete(oldest)
    memoryBytes -= levels.byteLength
  }
}

let scratch: CanvasRenderingContext2D | null = null

async function decode(blob: Blob, encoding: RadarEncoding): Promise<RadarPicture> {
  // Raw tiles are measurements, not colours: a colour profile must not touch them.
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none' })
  const { left, top, width, height } =
    encoding === 'chmi' ? CHMI_RADAR_IMAGE : { left: 0, top: 0, width: RADAR_TILE_SIZE, height: RADAR_TILE_SIZE }
  scratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  // Setting the size also clears what the previous picture left behind.
  scratch.canvas.width = width
  scratch.canvas.height = height
  scratch.drawImage(bitmap, -left, -top)
  bitmap.close()
  const levels = decodeLevels(scratch.getImageData(0, 0, width, height).data, encoding)
  return { levels, width, height, snow: encoding !== 'chmi' && hasSnow(levels) }
}

async function fetchPicture({ url, encoding, operaTile }: PictureRequest, signal: AbortSignal, urgent: boolean) {
  const request = () => fetch(url, { signal, priority: urgent ? 'high' : 'low' } as RequestInit)
  // A phone drops a connection now and then; one more try is cheaper than a hole in the rain.
  const response = await request().catch((error) => {
    if (signal.aborted) throw error
    return request()
  })
  if (!response.ok) throw new Error(`Radar picture ${response.status}`)
  if (operaTile !== undefined) {
    const levels = new Uint8Array(await response.arrayBuffer())
    if (levels.length !== 512 * 512) throw new Error('Invalid OPERA tile')
    return { levels, width: 512, height: 512, snow: false }
  }
  return decode(await response.blob(), encoding)
}

/**
 * Loads the pictures one map asks for. Every call of `want` replaces the previous wish list: what is no longer on it
 * (another place, zoom or source) is cancelled, the rest arrives in the order given.
 */
export function createPictureLoader(onSettled: (url: string) => void) {
  const running = new Map<string, AbortController>()
  let urgent: PictureRequest[] = []
  let later: PictureRequest[] = []
  let wanted = new Set<string>()

  const missing = ({ url }: PictureRequest) => !pictures.has(url) && !running.has(url) && !hasFailed(url)

  function load(request: PictureRequest, isUrgent: boolean) {
    const controller = new AbortController()
    running.set(request.url, controller)
    const timer = setTimeout(() => controller.abort(new Error('timeout')), TIMEOUT_MS)
    fetchPicture(request, controller.signal, isUrgent)
      .then((picture) => {
        if (!pictures.has(request.url)) remember(request.url, picture, wanted)
      })
      .catch(() => {
        // Cancelled on purpose is not a failure; the picture may be wanted again in a second.
        if (running.get(request.url) === controller) failedAt.set(request.url, Date.now())
      })
      .finally(() => {
        clearTimeout(timer)
        if (running.get(request.url) !== controller) return
        running.delete(request.url)
        loadMissing()
        onSettled(request.url)
      })
  }

  function loadMissing() {
    // A phone in a pocket should not keep its radio on; the map asks again when it is looked at.
    if (document.visibilityState === 'hidden') return
    for (const request of urgent) if (missing(request)) load(request, true)
    for (const request of later) {
      if (running.size >= MAX_PRELOADS) break
      if (missing(request)) load(request, false)
    }
  }

  function want(nextUrgent: PictureRequest[], nextLater: PictureRequest[]) {
    urgent = nextUrgent
    // A native OPERA tile occupies four times as much memory. Keep at least one full frame ahead.
    const limit = nextUrgent[0]?.operaTile !== undefined ? Math.max(nextUrgent.length, MAX_WANTED_AHEAD / 4) : MAX_WANTED_AHEAD
    later = nextLater.slice(0, limit)
    wanted = new Set([...urgent, ...later].map(({ url }) => url))
    for (const [url, controller] of running) {
      if (wanted.has(url)) continue
      running.delete(url)
      controller.abort()
    }
    loadMissing()
  }

  return {
    want,
    isLoaded: (url: string) => pictures.has(url),
    hasFailed,
    stop: () => want([], []),
  }
}
