import { useEffect, useState } from 'react'

const TICK_MS = 60_000

/** The current time, moving on by itself so "now" on an open screen does not stay in the past. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const tick = () => setNow(Date.now())
    const interval = setInterval(tick, TICK_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])

  return now
}
