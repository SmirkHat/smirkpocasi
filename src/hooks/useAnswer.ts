import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { NO_ANSWER, loadAnswer, readAnswer, subscribeToAnswers, type Answer } from '@/lib/answers'

/** Shows what is known at once and brings a newer answer behind it. Older than `maxAgeMs` it is not shown at all. */
export function useAnswer<T>(path: string, { keep = false, maxAgeMs, refreshMs }: { keep?: boolean; maxAgeMs: number; refreshMs?: number }) {
  const answer = useSyncExternalStore(subscribeToAnswers, () => readAnswer(path), () => NO_ANSWER) as Answer<T>

  useEffect(() => {
    void loadAnswer(path, { keep })
    if (!refreshMs) return undefined
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadAnswer(path, { keep, freshMs: refreshMs / 2 })
    }
    const timer = setInterval(refresh, refreshMs)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [keep, path, refreshMs])

  const retry = useCallback(() => void loadAnswer(path, { keep, freshMs: 0 }), [keep, path])
  const isTooOld = answer.data !== null && Date.now() - answer.receivedAt > maxAgeMs
  return { ...answer, data: isTooOld ? null : answer.data, retry }
}
