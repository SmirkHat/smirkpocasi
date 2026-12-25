import { useEffect, useRef, useState } from 'react'
import { CHMI_MAX_STATION_KM, locationInHydroCoverage } from '../utils/geo'
import { badAnswer, failureMessage } from '../utils/loadFailure'
import { apiUrl } from '@/lib/apiBase'

/** The card on the home page and the page itself ask for different numbers of places. With one slot each would erase the other. */
const cacheKey = (limit) => `smirkpocasi:last-hydro:${limit}`
const FRESH_MS = 10 * 60 * 1000
const OFFLINE_MAX_AGE_MS = 12 * 60 * 60 * 1000

type HydroState = { key: string | null; data: any; loading: boolean; error: string | null }

const EMPTY_STATE: HydroState = { key: null, data: null, loading: false, error: null }

function requestKey(limit, lat, lon, query) {
  return `${limit}|${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}|${query}`
}

function readCache(limit, key, maxAgeMs) {
  if (typeof window === 'undefined') return null
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey(limit)) as string)
    if (cached?.key !== key) return null
    return Date.now() - Date.parse(cached.payload?.updatedAt) < maxAgeMs ? cached.payload : null
  } catch {
    return null
  }
}

function writeCache(limit, key, payload) {
  try {
    localStorage.setItem(cacheKey(limit), JSON.stringify({ key, payload }))
  } catch {
    localStorage.removeItem(cacheKey(limit))
  }
}

export function useHydro(limit = 20, location: any = null, query = '') {
  const lat = location?.lat
  const lon = location?.lon
  const inCoverage = locationInHydroCoverage({ lat, lon })
  const key = inCoverage ? requestKey(limit, lat, lon, query) : null
  // Always start empty so SSR and the first client paint match.
  const [state, setState] = useState<HydroState>(EMPTY_STATE)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!key) return undefined

    const showSavedWhileLoading = () => setState({ key, data: !query ? readCache(limit, key, FRESH_MS) : null, loading: true, error: null })
    showSavedWhileLoading()

    const controller = new AbortController()

    const fetchData = () => {
      const params = new URLSearchParams({ limit: String(limit) })
      if (query) params.set('q', query)
      if (lat !== undefined && lon !== undefined) {
        params.set('lat', String(lat))
        params.set('lon', String(lon))
      }

      fetch(apiUrl(`/api/hydro?${params}`), { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw badAnswer(response)
          return response.json()
        })
        .then((hydro) => {
          // The server's own time: a copy kept on the way must not pass for data from this moment.
          const payload = { ...hydro, updatedAt: hydro.updated ?? new Date().toISOString() }
          if (!query) writeCache(limit, key, payload)
          setState({ key, data: payload, loading: false, error: null })
        })
        .catch((fetchError) => {
          if (fetchError.name === 'AbortError') return
          setState({
            key,
            data: !query ? readCache(limit, key, OFFLINE_MAX_AGE_MS) : null,
            loading: false,
            error: failureMessage(fetchError),
          })
        })
    }

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(fetchData, query ? 300 : 0)

    const refresh = () => {
      if (document.visibilityState === 'visible') fetchData()
    }
    // A phone waking the page up hours later must not present the rivers of the morning.
    const onResume = () => {
      if (document.visibilityState !== 'visible' || (!query && readCache(limit, key, FRESH_MS))) return
      showSavedWhileLoading()
      fetchData()
    }
    const interval = setInterval(refresh, FRESH_MS)
    document.addEventListener('visibilitychange', onResume)
    window.addEventListener('online', onResume)

    return () => {
      controller.abort()
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onResume)
      window.removeEventListener('online', onResume)
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [key, limit, query, lat, lon])

  // Stations from the previous place are dropped while rendering, before the effect above runs.
  const { data, loading, error } =
    key && state.key === key ? state : { ...EMPTY_STATE, loading: key != null || location == null }

  const sortedProfiles = (data?.profiles || [])
    .map((p) => ({
      ...p,
      distance: p._dist !== undefined && p._dist !== Infinity ? Math.round(p._dist) : undefined,
    }))
    .filter((p) => p.distance == null || p.distance <= CHMI_MAX_STATION_KM)

  return {
    data: data
      ? {
          ...data,
          profiles: sortedProfiles,
          total: sortedProfiles.length,
          mapStations: Array.isArray(data.mapStations) ? data.mapStations : [],
        }
      : data,
    loading,
    error,
    offline: Boolean(error && data),
    // Until the place is known, assume rivers rather than flashing the seaside layout.
    available: inCoverage || location == null,
  }
}
