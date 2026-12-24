const RETRY_AFTER_FAILURE_MS = 45 * 1000
const REFRESH_AHEAD_SHARE = 0.6

/**
 * A nationwide file kept in memory for every place. Concurrent requests share one download, and one that
 * takes longer than a page may wait still lands here for the next visitor.
 * `keepOnErrorMs` is how old the last good copy may get while its source is down.
 */
export function createDataset<T>(options: {
  ttlMs: number
  keepOnErrorMs?: number
  load: (previous: T | null) => Promise<T>
}) {
  const { ttlMs, keepOnErrorMs = 0, load } = options
  let value: T | null = null
  let loadedAt = Number.NEGATIVE_INFINITY
  let failure: { until: number; error: unknown } | null = null
  let pending: Promise<T> | null = null

  function refresh() {
    pending ||= load(value)
      .then((loaded) => {
        value = loaded
        loadedAt = Date.now()
        failure = null
        return loaded
      })
      .catch((error) => {
        failure = { until: Date.now() + RETRY_AFTER_FAILURE_MS, error }
        throw error
      })
      .finally(() => {
        pending = null
      })
    return pending
  }

  async function current(): Promise<T> {
    const age = Date.now() - loadedAt
    if (value !== null && age < ttlMs) return value
    try {
      if (failure && Date.now() < failure.until) throw failure.error
      return await refresh()
    } catch (error) {
      if (value !== null && age < keepOnErrorMs) return value
      throw error
    }
  }

  /** Called on a schedule, so that a visitor never waits for the download. */
  function refreshAhead() {
    if (Date.now() - loadedAt < ttlMs * REFRESH_AHEAD_SHARE) return
    if (failure && Date.now() < failure.until) return
    void refresh().catch(() => undefined)
  }

  return { current, refreshAhead }
}
