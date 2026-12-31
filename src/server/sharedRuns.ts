type SharedRun = { startedAt: number; expiresAt: number; promise: Promise<any> }
type Expiry<T> = (value: T, startedAt: number) => number

const FAILURE_CACHE_MS = 45 * 1000
// Longer than any run may take, so a run past this belongs to a host that slept in the meantime.
const SHARE_UNFINISHED_MS = 20 * 1000
const MAX_CACHED_RUNS = 1500
const OPEN_METEO_STEP_MS = 15 * 60 * 1000

const runs = new Map<string, SharedRun>()

/** A clock set back would otherwise stretch every lifetime by the same step. */
function isUsable(run: SharedRun, now: number) {
  return now >= run.startedAt && now < run.expiresAt
}

function pruneRuns(now: number) {
  for (const [key, run] of runs) {
    if (!isUsable(run, now)) runs.delete(key)
  }
  while (runs.size >= MAX_CACHED_RUNS) runs.delete(runs.keys().next().value as string)
}

/**
 * Shares one upstream call between concurrent requests and later repeats for the same ~1 km cell.
 * `run` must have its own timeout.
 */
export function sharedRun<T>(
  id: string,
  location: { lat: number; lon: number },
  run: () => Promise<T>,
  expiry: Expiry<T>,
): Promise<T> {
  return sharedRunByKey(`${id}:${location.lat.toFixed(2)},${location.lon.toFixed(2)}`, run, expiry)
}

export function sharedRunByKey<T>(key: string, run: () => Promise<T>, expiry: Expiry<NoInfer<T>>): Promise<T> {
  const startedAt = Date.now()
  const existing = runs.get(key)
  if (existing && isUsable(existing, startedAt)) return existing.promise

  const entry: SharedRun = { startedAt, expiresAt: startedAt + SHARE_UNFINISHED_MS, promise: run() }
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
  data: { current?: { time?: string; interval?: number }; utc_offset_seconds?: number } | null,
  startedAt: number,
) {
  const answered = Date.parse(`${data?.current?.time}Z`) - (data?.utc_offset_seconds ?? 0) * 1000
  const requested = Math.floor(startedAt / OPEN_METEO_STEP_MS) * OPEN_METEO_STEP_MS
  // GEM moves `current` by the hour, so its time says nothing about being late.
  const movesEveryStep = data?.current?.interval === OPEN_METEO_STEP_MS / 1000
  const step = movesEveryStep && requested - answered === OPEN_METEO_STEP_MS ? answered : requested
  return step + OPEN_METEO_STEP_MS
}
