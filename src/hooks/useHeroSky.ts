import { useEffect, useState } from 'react'
import { apiUrl } from '@/lib/apiBase'
import type { HeroSky } from '../config/heroSky'

/** The radar has a picture every five minutes and the satellite every ten or fifteen. */
const REFRESH_MS = 5 * 60 * 1000
const TIMEOUT_MS = 15 * 1000

/**
 * What the satellite and the radar see over the place. It only draws the sky over the photo, so it is asked for after the
 * weather is on the page, and without it the sky follows the forecast.
 */
export function useHeroSky({ lat, lon }: { lat?: number; lon?: number }, wanted: boolean) {
  const url = wanted && Number.isFinite(lat) && Number.isFinite(lon) ? apiUrl(`/api/hero-sky?lat=${Number(lat).toFixed(2)}&lon=${Number(lon).toFixed(2)}`) : null
  const [answer, setAnswer] = useState<{ url: string; sky: HeroSky } | null>(null)

  useEffect(() => {
    if (!url) return undefined
    const controller = new AbortController()
    let askedAt = 0
    const load = () => {
      if (document.visibilityState === 'hidden' || Date.now() - askedAt < REFRESH_MS - 1000) return
      askedAt = Date.now()
      fetch(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(TIMEOUT_MS)]) })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`Hero sky ${response.status}`))))
        .then((sky: HeroSky) => setAnswer({ url, sky }))
        // An old sky would show rain that is over.
        .catch(() => controller.signal.aborted || setAnswer(null))
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    document.addEventListener('visibilitychange', load)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [url])

  return answer && answer.url === url ? answer.sky : null
}
