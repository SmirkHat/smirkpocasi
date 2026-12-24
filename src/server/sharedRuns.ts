type SharedRun = { expiresAt: number; promise: Promise<any> }
type Expiry<T> = (value: T, startedAt: number) => number

const FAILURE_CACHE_MS = 45 * 1000
const MAX_CACHED_RUNS = 1500
const OPEN_METEO_STEP_MS = 15 * 60 * 1000

const runs = new Map<string, SharedRun>()

function pruneRuns(now: number) {
  for (const [key, run] of runs) {
    if (now >= run.expiresAt) runs.delete(key)
  }
  while (runs.size >= MAX_CACHED_RUNS) runs.delete(runs.keys().next().value as string)
}

/**
 * Shares one upstream call between concurrent requests and later repeats for the same ~1 km cell.
 * `run` must have its own timeout: an unfinished call is shared until it settles.
 */
export function sharedRun<T>(
  id: string,
  location: { lat: number; lon: number },
  run: () => Promise<T>,
  expiry: Expiry<T>,
): Promise<T> {
  const key = `${id}:${location.lat.toFixed(2)},${location.lon.toFixed(2)}`
  const startedAt = Date.now()
  const existing = runs.get(key)
  if (existing && startedAt < existing.expiresAt) return existing.promise

  const entry: SharedRun = { expiresAt: Infinity, promise: run() }
  entry.promise.then(
    (value) => {
      entry.expiresAt = expiry(value, startedAt)
    },
    () => {
      entry.expiresAt = startedAt + FAILURE_CACHE_MS
    },
  )
  pruneRuns(startedAt)
  runs.set(key, entry)
  return entry.promise
}

export function expiresAfter(ms: number): Expiry<unknown> {
  return (_value, startedAt) => startedAt + ms
}

/**
 * Open-Meteo moves `current` in 15-minute steps and its models change every few hours, so within
 * one step a repeated request returns the same numbers and only spends the daily quota.
 * The step is read from the answer: right after a boundary the upstream may still send the old one.
 */
export function untilNextOpenMeteoStep(
  data: { current?: { time?: string }; utc_offset_seconds?: number } | null,
  startedAt: number,
) {
  const answered = Date.parse(`${data?.current?.time}Z`) - (data?.utc_offset_seconds ?? 0) * 1000
  const requested = Math.floor(startedAt / OPEN_METEO_STEP_MS) * OPEN_METEO_STEP_MS
  // Some models move `current` by the hour; asking them again within the step would not help.
  const step = requested - answered === OPEN_METEO_STEP_MS ? answered : requested
  return step + OPEN_METEO_STEP_MS
}
