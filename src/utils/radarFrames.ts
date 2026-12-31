import { RADAR_CATALOG_PATHS, RADAR_SOURCE_NAMES, type RadarSource } from '@/config/radar'
import { apiUrl } from '@/lib/apiBase'
import { takePrefetched } from '@/lib/headPrefetch'
import { timeoutSignal, untilAborted } from './untilAborted'

export type RadarFrame = {
  id: string
  source: RadarSource
  kind: 'history' | 'nowcast'
  timeMs: number
  /** Tile sources: where the tiles of this moment are. */
  host?: string
  path?: string
  /** Which computation a forecast comes from; each one replaces the pictures under the same addresses. */
  run?: number
  /** ČHMÚ: the one image of this moment. */
  url?: string
  /** The last measured frame, moved on with the wind on this device. */
  extrapolated?: boolean
  shiftLat?: number
  shiftLon?: number
}

const STEP_MS = 10 * 60 * 1000
const CATALOG_TIMEOUT_MS = 8000
/** An older picture says nothing about the rain now, whatever the reason that no newer one came. */
export const CURRENT_FRAME_MAX_AGE_MS = 30 * 60 * 1000
/** Just under two turns of the page's minute clock, so an open radar asks every other minute. */
const REUSE_CATALOG_MS = 110 * 1000

export function isForecast(frame: RadarFrame | undefined) {
  return frame?.kind === 'nowcast'
}

export function latestObservationIndex(frames: RadarFrame[]) {
  return Math.max(0, frames.findLastIndex((frame) => !isForecast(frame)))
}

export function isCurrent(frames: RadarFrame[]) {
  const latest = frames[latestObservationIndex(frames)]
  return Boolean(latest) && !isForecast(latest) && Date.now() - latest.timeMs < CURRENT_FRAME_MAX_AGE_MS
}

function tileFrames(source: RadarSource, { host, radar }): RadarFrame[] {
  const past = radar?.past ?? []
  const nowcast = radar?.nowcast ?? []
  const lastTime = Number(past.at(-1)?.time ?? 0)
  // A new measurement is listed up to two minutes before the forecast is computed anew; then the list grows longer.
  const run = nowcast.at(-1)?.time
  const measured = past.map(({ time, path }): RadarFrame => (
    { id: `${source}-${time}`, source, kind: 'history', timeMs: time * 1000, host, path }
  ))
  // RainViewer's free list has no forecast; the map then adds its own estimate.
  const forecast = nowcast.filter(({ time }) => time > lastTime).map(({ time, path }): RadarFrame => (
    { id: `${source}-${run}+${time}`, source, kind: 'nowcast', timeMs: time * 1000, host, path, run }
  ))
  return [...measured, ...forecast]
}

function chmiFrames({ frames = [] }): RadarFrame[] {
  const all = frames.map((frame): RadarFrame => ({
    id: frame.id,
    source: 'chmi',
    kind: frame.type === 'nowcast' ? 'nowcast' : 'history',
    timeMs: Date.parse(frame.time),
    url: apiUrl(frame.url),
  }))
  const lastMs = all.filter((frame) => !isForecast(frame)).at(-1)?.timeMs ?? 0
  // Measured every 5 minutes but forecast every 10: played as it comes, the rain would double its speed at "now".
  return all.filter((frame) => (isForecast(frame) ? frame.timeMs > lastMs : (lastMs - frame.timeMs) % STEP_MS === 0))
}

export function framesFromCatalog(source: RadarSource, catalog: any): RadarFrame[] {
  if (source === 'opera') {
    return catalog.times.map((timeMs: number) => ({
      source, id: `opera-${timeMs}`, kind: 'history', timeMs, url: apiUrl(`/api/opera-radar?time=${timeMs}`),
    }))
  }
  return source === 'chmi' ? chmiFrames(catalog) : tileFrames(source, catalog)
}

const catalogKey = (source: RadarSource) => `smirkpocasi:radar-catalog:${source}`

function readCatalog(source: RadarSource): { at: number; catalog: unknown } | null {
  try {
    return JSON.parse(localStorage.getItem(catalogKey(source)))
  } catch {
    return null
  }
}

function writeCatalog(source: RadarSource, catalog: unknown) {
  try {
    localStorage.setItem(catalogKey(source), JSON.stringify({ at: Date.now(), catalog }))
  } catch {
    // Full or blocked storage must not take the radar down with it.
  }
}

/** One limit for all of it, also for the request that the HTML started without one: the next source may still work. */
async function fetchCatalog(source: RadarSource) {
  const url = apiUrl(RADAR_CATALOG_PATHS[source])
  const signal = timeoutSignal(CATALOG_TIMEOUT_MS)
  const started = takePrefetched('radar', url)
  const prefetched = started && (await untilAborted(started.catch(() => null), signal))
  const response = prefetched?.ok ? prefetched : await fetch(url, { signal })
  if (!response.ok) throw new Error(`${RADAR_SOURCE_NAMES[source]} ${response.status}`)
  const catalog = await untilAborted(response.json(), signal)
  writeCatalog(source, catalog)
  return catalog
}

async function loadSource(source: RadarSource): Promise<RadarFrame[]> {
  const stored = readCatalog(source)
  if (stored && Date.now() - stored.at < REUSE_CATALOG_MS) return framesFromCatalog(source, stored.catalog)
  try {
    return framesFromCatalog(source, await fetchCatalog(source))
  } catch (error) {
    const frames = stored ? framesFromCatalog(source, stored.catalog) : []
    if (isCurrent(frames)) return frames
    throw error
  }
}

export type LoadedRadar = { source: RadarSource; frames: RadarFrame[] }

/**
 * Frames of the first source that has a current picture, starting with the chosen one: a radar that is down or stuck
 * must not pass for dry weather. When all of them are old, the chosen one is returned and its labels say how old.
 */
export async function loadRadar(sources: RadarSource[]): Promise<LoadedRadar | null> {
  let outdated: LoadedRadar | null = null
  for (const source of sources) {
    try {
      const frames = await loadSource(source)
      if (isCurrent(frames)) return { source, frames }
      if (frames.length) outdated ??= { source, frames }
    } catch {
      // The next source may still work.
    }
  }
  return outdated
}

const MINUTE_MS = 60 * 1000

/** How far from now the shown picture is. Measured by the clock: the newest picture itself is some minutes old. */
export function frameAgeLabel(frame: RadarFrame, now: number) {
  const minutes = Math.round((frame.timeMs - now) / MINUTE_MS)
  if (isForecast(frame)) {
    const name = frame.extrapolated ? 'odhad' : 'výhled'
    return minutes > 0 ? `${name} za ${minutes} min` : `${name} na teď`
  }
  return minutes < 0 ? `před ${-minutes} min` : 'teď'
}
