import type { FallenRain } from '../utils/fallenRain'
import { createDataset, withoutLongWait } from './dataset'
import { MAP, isMeasured, mapPoint, readRadarMap, type Point } from './radarMap'

const BASE = 'https://opendata.chmi.cz/meteorology/weather/radar/composite/merge1h/png/'
const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const HOURS = 24
/**
 * A sum comes out 20 minutes after its hour. ČHMÚ replaces it an hour and a quarter later, but against the gauges of a
 * rainy night that changed nothing, so every file is downloaded once.
 */
const PUBLISHED_AFTER_MS = 21 * MINUTE_MS
/** The forecast stands in for the hours that are missing at the end. With more of them it is hardly a measurement. */
const MAX_AGE_MS = 4 * HOUR_MS
const PARALLEL_DOWNLOADS = 6
/** One file that hangs must leave the others enough of the ten seconds that a dataset has. */
const FILE_TIMEOUT_MS = 3000
/** A broken file is a gap until ČHMÚ repairs or replaces it. */
const RETRY_BROKEN_MS = 5 * MINUTE_MS

/**
 * What each colour of the picture stands for. Up to 4.6 mm it is the mean of ČHMÚ's exact values under that colour in 173
 * hours of December 2026, higher ones did not occur and have the middle of their class.
 */
const LEVEL_MM = [0, 0.14, 0.39, 0.73, 1.3, 2.5, 4.6, 7.5, 12, 17, 24, 34, 49, 69, 89, 120]

/** `maps` start with the oldest hour. */
type LastHours = { until: number; maps: (Uint8Array | null)[]; renewsAt: number }

/** The sums that are here already, by the end of their hour. A slow start of the server does not begin from nothing again. */
const sums = new Map<number, Uint8Array>()

function fileOf(endsAt: number) {
  const digits = new Date(endsAt).toISOString().replace(/\D/g, '')
  return `pacz2gmaps3.merge.${digits.slice(0, 8)}.${digits.slice(8, 12)}.60.png`
}

async function downloadSum(endsAt: number, signal: AbortSignal) {
  const response = await fetch(BASE + fileOf(endsAt), { signal: AbortSignal.any([signal, AbortSignal.timeout(FILE_TIMEOUT_MS)]) })
  if (response.status === 404) return
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  sums.set(endsAt, readRadarMap(Buffer.from(await response.arrayBuffer())))
}

/** False when the file is broken and worth asking for again soon. It must not take the other hours with it. */
async function loadSum(endsAt: number, signal: AbortSignal) {
  if (sums.has(endsAt)) return true
  try {
    await downloadSum(endsAt, signal)
    return true
  } catch (error) {
    if (signal.aborted) throw error
    console.error(`ČHMÚ rain sums: ${fileOf(endsAt)}:`, error instanceof Error ? error.message : error)
    return false
  }
}

async function newestSum(signal: AbortSignal) {
  const newest = Math.floor((Date.now() - PUBLISHED_AFTER_MS) / HOUR_MS) * HOUR_MS
  for (let endsAt = newest; endsAt >= Date.now() - MAX_AGE_MS; endsAt -= HOUR_MS) {
    await loadSum(endsAt, signal)
    if (sums.has(endsAt)) return endsAt
  }
  throw new Error('ČHMÚ has not published a rain sum for hours.')
}

async function loadLastHours(_: LastHours | null, signal: AbortSignal): Promise<LastHours> {
  const until = await newestSum(signal)
  const ends = Array.from({ length: HOURS }, (_, hoursBack) => until - hoursBack * HOUR_MS)
  let hasBroken = false
  for (let start = 0; start < HOURS; start += PARALLEL_DOWNLOADS) {
    const loaded = await Promise.all(ends.slice(start, start + PARALLEL_DOWNLOADS).map((endsAt) => loadSum(endsAt, signal)))
    hasBroken ||= loaded.includes(false)
  }
  for (const endsAt of sums.keys()) if (endsAt < ends[HOURS - 1]) sums.delete(endsAt)
  const nextSumAt = until + HOUR_MS + PUBLISHED_AFTER_MS
  return {
    until,
    maps: ends.map((endsAt) => sums.get(endsAt) ?? null).reverse(),
    renewsAt: hasBroken ? Math.min(nextSumAt, Date.now() + RETRY_BROKEN_MS) : nextSumAt,
  }
}

export const lastHoursOfRain = createDataset({
  ttlMs: HOUR_MS,
  renewsAt: ({ renewsAt }) => renewsAt,
  keepOnErrorMs: MAX_AGE_MS,
  load: loadLastHours,
})

function mmAt(map: Uint8Array | null, point: Point) {
  return map && isMeasured(map, point) ? (LEVEL_MM[map[point.row * MAP.width + point.col]] ?? null) : null
}

function fallenIn(lastHours: LastHours | null, lat: number, lon: number): FallenRain | null {
  if (!lastHours || Date.now() - lastHours.until > MAX_AGE_MS) return null
  const point = mapPoint(lat, lon)
  const hourlyMm = lastHours.maps.map((map) => mmAt(map, point))
  if (hourlyMm.every((mm) => mm === null)) return null
  return { until: new Date(lastHours.until).toISOString(), hourlyMm }
}

/** What fell at a place in Czechia or close to it. Null where or when there is no measurement, which is not the same as dry. */
export async function fallenRainAt(lat: number, lon: number): Promise<FallenRain | null> {
  return fallenIn(await withoutLongWait(lastHoursOfRain.current()), lat, lon)
}

/** The same from the sums in memory. Nobody waits for a download here. */
export function fallenRainAtHand(lat: number, lon: number) {
  return fallenIn(lastHoursOfRain.atHand(), lat, lon)
}
