import { useEffect, useRef, useState } from 'react'
import { apiUrl } from '@/lib/apiBase'
import type { Lightning } from '../config/lightning'
import { isLightningCurrent } from '../utils/lightning'

/** A little under the steps of the page's minute clock. */
const REFRESH_MS = 4.5 * 60 * 1000
const REFRESH_INCOMPLETE_MS = 50 * 1000
const TIMEOUT_MS = 12 * 1000

/**
 * Flashes seen by the satellite, loaded only while `wanted` and while somebody is looking. `isMissing` tells a source that
 * does not answer from an hour in which it saw nothing.
 */
export function useLightning(wanted: boolean, now: number) {
  const [lightning, setLightning] = useState<Lightning | null>(null)
  const [hasFailed, setHasFailed] = useState(false)
  const askedAt = useRef(Number.NEGATIVE_INFINITY)

  useEffect(() => {
    const isIncomplete = hasFailed || Boolean(lightning?.gaps.length)
    const waitMs = isIncomplete ? REFRESH_INCOMPLETE_MS : REFRESH_MS
    if (!wanted || document.visibilityState === 'hidden' || Math.abs(now - askedAt.current) < waitMs) return
    askedAt.current = now
    fetch(apiUrl('/api/lightning'), { signal: AbortSignal.timeout(TIMEOUT_MS) })
      .then((response) => {
        if (!response.ok) throw new Error(`Lightning ${response.status}`)
        return response.json()
      })
      .then(
        (next: Lightning) => {
          setLightning(next)
          setHasFailed(false)
        },
        () => setHasFailed(true),
      )
  }, [hasFailed, lightning, now, wanted])

  const current = wanted && !hasFailed && isLightningCurrent(lightning, now) ? lightning : null
  return { lightning: current, isMissing: wanted && !current && (hasFailed || lightning !== null) }
}
