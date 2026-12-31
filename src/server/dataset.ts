const LOAD_TIMEOUT_MS = 10 * 1000
/** Past this a download counts as stuck and the next request starts its own. */
const SHARE_PENDING_MS = 3 * 1000
/** How long a request waits for newer data when the copy in memory is still good enough to show. */
const NEWER_COPY_WAIT_MS = 300
const RETRY_AFTER_FAILURE_MS = 45 * 1000
const REFRESH_AHEAD_SHARE = 0.6
const ASK_FOR_LATE_FILE_MS = 60 * 1000
/** For data that only improve the page: without a copy in memory a visitor waits no longer than for the other sources. */
const MAX_WAIT_MS = 1000

type Download<T> = { startedAt: number; promise: Promise<T> }

/** Measured on the clock, not by a timer: an instance frozen in the middle of a download has lost its timers. */
function isWithin(startedAt: number, ms: number) {
  const age = Date.now() - startedAt
  return age >= 0 && age < ms
}

function after(ms: number) {
  return new Promise<null>((resolve) => setTimeout(resolve, ms, null))
}

/** What a dataset has within the time a visitor may wait, or null. Never rejects. */
export async function withoutLongWait<T>(value: Promise<T>, waitMs = MAX_WAIT_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const patience = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, waitMs, null)
  })
  const result = await Promise.race([value.catch(() => null), patience])
  clearTimeout(timer)
  return result
}

/**
 * A nationwide file kept in memory for every place. Concurrent requests share one download, and one that
 * takes longer than a page may wait still lands here for the next visitor.
 * `keepOnErrorMs` is how old the last good copy may get while its source is down or slow.
 * `renewsAt` is for files that come out on a schedule: the time when there should be something newer. Nobody asks
 * before it, and `ttlMs` is then only the longest time to go without asking.
 */
export function createDataset<T>(options: {
  ttlMs: number | ((value: T) => number)
  renewsAt?: (value: T) => number
  keepOnErrorMs?: number
  /** Must reject anything but a complete file: whatever it returns replaces the last good copy. */
  load: (previous: T | null, signal: AbortSignal) => Promise<T>
}) {
  const { ttlMs, renewsAt, keepOnErrorMs = 0, load } = options
  let copy: { value: T; startedAt: number; loadedAt: number } | null = null
  let failure: { at: number; error: unknown } | null = null
  let pending: Download<T> | null = null

  /** `share` is the part of the lifetime after which a visitor may be spared the wait. A schedule leaves no room for it. */
  function isCurrent({ value, loadedAt }: { value: T; loadedAt: number }, share = 1) {
    const lifetimeMs = typeof ttlMs === 'function' ? ttlMs(value) : ttlMs
    if (!renewsAt) return isWithin(loadedAt, lifetimeMs * share)
    const untilRenewalMs = renewsAt(value) - loadedAt
    // A late file is asked for every minute at first. One that is an hour late has probably stopped.
    const waitMs = untilRenewalMs > 0 ? untilRenewalMs : -untilRenewalMs / 2
    return isWithin(loadedAt, Math.min(lifetimeMs, Math.max(ASK_FOR_LATE_FILE_MS, waitMs)))
  }

  async function download(startedAt: number): Promise<T> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Error('Dataset timeout.'))
      }, LOAD_TIMEOUT_MS)
    })
    try {
      const value = await Promise.race([load(copy?.value ?? null, controller.signal), timeout])
      if (!copy || startedAt >= copy.startedAt) copy = { value, startedAt, loadedAt: Date.now() }
      failure = null
      return value
    } catch (error) {
      if (!copy || startedAt >= copy.startedAt) failure = { at: Date.now(), error }
      throw error
    } finally {
      clearTimeout(timer)
      if (pending?.startedAt === startedAt) pending = null
    }
  }

  function refresh() {
    if (pending && isWithin(pending.startedAt, SHARE_PENDING_MS)) return pending.promise
    const startedAt = Date.now()
    pending = { startedAt, promise: download(startedAt) }
    return pending.promise
  }

  function recentFailure() {
    return failure && isWithin(failure.at, RETRY_AFTER_FAILURE_MS) ? failure : null
  }

  async function current(): Promise<T> {
    if (copy && isCurrent(copy)) return copy.value
    const known = copy && isWithin(copy.loadedAt, keepOnErrorMs) ? copy.value : null
    const failed = recentFailure()
    if (failed) {
      if (known !== null) return known
      throw failed.error
    }
    if (known === null) return refresh()
    return (await Promise.race([refresh().catch(() => null), after(NEWER_COPY_WAIT_MS)])) ?? known
  }

  /** Called on a schedule, so that a visitor never waits for the download. Settles with it and never rejects. */
  async function refreshAhead() {
    if (copy && isCurrent(copy, REFRESH_AHEAD_SHARE)) return
    if (recentFailure()) return
    await refresh().catch(() => undefined)
  }

  /**
   * What `current` would settle for, but at once, or null. For an answer that must not wait for any download: it only
   * starts the one that is due, for whoever comes next.
   */
  function atHand(): T | null {
    void refreshAhead()
    return copy && (isCurrent(copy) || isWithin(copy.loadedAt, keepOnErrorMs)) ? copy.value : null
  }

  /** When the copy in memory was downloaded; in an outage that is long before the request that gets it. */
  function loadedAt() {
    return copy ? new Date(copy.loadedAt).toISOString() : null
  }

  return { current, atHand, refreshAhead, loadedAt }
}
