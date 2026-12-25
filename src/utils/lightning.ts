import { LIGHTNING_AREA, LIGHTNING_PICTURE_MS, type Lightning } from '../config/lightning'
import { distanceMeters } from './locationPolicy'

const MINUTE_MS = 60 * 1000
/** The server gives up after half an hour. A list that grew old in an open page is no better. */
const MAX_AGE_MS = 35 * MINUTE_MS
/** How long after a flash it stays on the map, and how strongly. Storms move about 25 km in half an hour. */
const FADING = [
  { untilMs: 10 * MINUTE_MS, opacity: 1 },
  { untilMs: 20 * MINUTE_MS, opacity: 0.55 },
  { untilMs: 30 * MINUTE_MS, opacity: 0.25 },
]
const WORTH_MENTIONING_KM = 100
const WORTH_MENTIONING_MS = 30 * MINUTE_MS
/** Two pictures: the newest alone may miss the closer flash that the one before it has. */
const SAME_MOMENT_MS = 2 * LIGHTNING_PICTURE_MS

export type Flash = { lat: number; lon: number; opacity: number }

export function isInLightningArea({ lat, lon }: { lat: number; lon: number }) {
  const { latMin, latMax, lonMin, lonMax } = LIGHTNING_AREA
  return lat >= latMin && lat <= latMax && lon >= lonMin && lon <= lonMax
}

export function isLightningCurrent(lightning: Lightning | null, now: number) {
  return Boolean(lightning) && now - lightning.newestMs < MAX_AGE_MS
}

/** How much the satellite's pictures say about a moment. Unless it is 'all', a map without flashes says nothing. */
export function coverageOf({ newestMs, gaps }: Lightning, timeMs: number): 'all' | 'part' | 'none' {
  // The radar is ten minutes ahead of the satellite. Until then the flashes of the pictures before are still drawn.
  if (timeMs > newestMs + 3 * LIGHTNING_PICTURE_MS || timeMs <= newestMs - 60 * MINUTE_MS) return 'none'
  const [strongest] = FADING
  return gaps.some((startMs) => {
    const age = timeMs - (startMs + LIGHTNING_PICTURE_MS)
    return age >= 0 && age < strongest.untilMs
  }) ? 'part' : 'all'
}

/** The flashes that belong to a radar picture, newest picture first and the strongest places first within each. */
export function flashesAt({ pictures }: Lightning, timeMs: number): Flash[] {
  return pictures.toReversed().flatMap(({ startMs, flashes }) => {
    const age = timeMs - (startMs + LIGHTNING_PICTURE_MS)
    const opacity = age < 0 ? undefined : FADING.find(({ untilMs }) => age < untilMs)?.opacity
    return opacity ? flashes.map(([lat, lon]) => ({ lat, lon, opacity })) : []
  })
}

/** Leaves out points that would cover an earlier one, so that a zoomed out storm does not hide its own radar picture. */
export function thinOut<T extends { x: number; y: number }>(points: T[], spacing: number): T[] {
  const kept: T[] = []
  for (const point of points) {
    if (kept.every(({ x, y }) => Math.hypot(x - point.x, y - point.y) >= spacing)) kept.push(point)
  }
  return kept
}

/** The closest of the latest flashes around a place, or null. Null never means that there was none: some are missed. */
export function latestFlashNear({ pictures }: Lightning, place: { lat: number; lon: number }, now: number) {
  const near = pictures.flatMap(({ startMs, flashes }) =>
    flashes.map(([lat, lon]) => ({ startMs, km: distanceMeters(place, { lat, lon }) / 1000 })),
  ).filter(({ startMs, km }) => km <= WORTH_MENTIONING_KM && now - startMs < WORTH_MENTIONING_MS)
  const latestMs = Math.max(...near.map(({ startMs }) => startMs))
  const candidates = near.filter(({ startMs }) => startMs > latestMs - SAME_MOMENT_MS)
  return candidates.reduce<(typeof near)[number] | null>((best, flash) => (best && best.km <= flash.km ? best : flash), null)
}

/** Against single storms on the radar the satellite was 6 km off in the middle, so the words are no finer than ten. */
export function distanceWords(km: number) {
  return km < 15 ? 'asi do 10 km odsud' : `asi ${Math.round(km / 10) * 10} km odsud`
}
