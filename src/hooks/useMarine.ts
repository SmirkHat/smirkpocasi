import { useEffect, useMemo, useState } from 'react'
import { badAnswer, failureMessage } from '../utils/loadFailure'
import { apiUrl } from '@/lib/apiBase'

/** One slot for the card on the home page and the page itself: both ask the same question. */
const CACHE_KEY = 'smirkpocasi:last-marine:all'
const FRESH_MS = 10 * 60 * 1000
/** Going between the pages asks for nothing again. */
const SKIP_REVALIDATE_MS = 60 * 1000
const MAX_SPOTS = 16
const OFFLINE_MAX_AGE_MS = 12 * 60 * 60 * 1000

type MarineState = { key: string | null; data: any; loading: boolean; error: string | null }

function requestKey(lat, lon) {
  return `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`
}

function readCache(key, maxAgeMs) {
  if (typeof window === 'undefined') return null
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) as string)
    if (cached?.key !== key) return null
    return Date.now() - Date.parse(cached.payload?.updatedAt) < maxAgeMs ? cached.payload : null
  } catch {
    return null
  }
}

function writeCache(key, payload) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ key, payload }))
  } catch {
    localStorage.removeItem(CACHE_KEY)
  }
}

/** The home page and the water page share the answer, so the second one opens with that of the first. */
export function useMarine(location: any = null) {
  const lat = location?.lat
  const lon = location?.lon
  const key = Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) && lat != null && lon != null
    ? requestKey(lat, lon)
    : null
  const [state, setState] = useState<MarineState>({ key: null, data: null, loading: true, error: null })
  // There is no key before hydration, so the first client render still matches the server's.
  const known = useMemo(() => (key ? readCache(key, FRESH_MS) : null), [key])

  useEffect(() => {
    if (!key) return undefined

    if (readCache(key, SKIP_REVALIDATE_MS)) return undefined

    const controller = new AbortController()
    const params = new URLSearchParams({ limit: String(MAX_SPOTS), lat: String(lat), lon: String(lon) })

    fetch(apiUrl(`/api/marine?${params}`), { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw badAnswer(response)
        return response.json()
      })
      .then((payload) => {
        const next = { ...payload, updatedAt: new Date().toISOString() }
        writeCache(key, next)
        setState({ key, data: next, loading: false, error: null })
      })
      .catch((fetchError) => {
        if (fetchError.name === 'AbortError') return
        setState({ key, data: readCache(key, OFFLINE_MAX_AGE_MS), loading: false, error: failureMessage(fetchError) })
      })

    return () => controller.abort()
  }, [key, lat, lon])

  // Spots from the previous place are dropped while rendering, before the effect above runs.
  const { data, loading, error } = state.key === key ? state : { data: known, loading: !known, error: null }

  return { data, loading, error, offline: Boolean(error && data) }
}
