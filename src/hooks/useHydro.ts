import { useEffect, useMemo, useState } from 'react'
import { CHMI_MAX_STATION_KM, locationInHydroCoverage } from '../utils/geo'
import { badAnswer, failureMessage } from '../utils/loadFailure'
import { apiUrl } from '@/lib/apiBase'
import { takePrefetched } from '@/lib/headPrefetch'
import { saveOrForget } from '@/lib/saveOrForget'

/** One slot for the card on the home page and the page itself: both ask the same question. */
const CACHE_KEY = 'smirkpocasi:last-hydro:all'
const FRESH_MS = 10 * 60 * 1000
/** Going between the pages asks for nothing again. */
const SKIP_REVALIDATE_MS = 60 * 1000
const OFFLINE_MAX_AGE_MS = 12 * 60 * 60 * 1000

type HydroState = { key: string | null; data: any; loading: boolean; error: string | null }

const EMPTY_STATE: HydroState = { key: null, data: null, loading: false, error: null }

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
  saveOrForget(CACHE_KEY, { key, payload })
}

/** The home page and the water page share the answer, so the second one opens with that of the first. */
export function useHydro(location: any = null) {
  const lat = location?.lat
  const lon = location?.lon
  const inCoverage = locationInHydroCoverage({ lat, lon })
  const key = inCoverage ? requestKey(lat, lon) : null
  const [state, setState] = useState<HydroState>(EMPTY_STATE)
  // There is no key before hydration, so the first client render still matches the server's.
  // Levels from this morning say more than an empty page. They carry their time, and new ones are on their way.
  const known = useMemo(() => (key ? readCache(key, OFFLINE_MAX_AGE_MS) : null), [key])

  useEffect(() => {
    if (!key) return undefined

    const controller = new AbortController()

    const fetchData = () => {
      const url = apiUrl(`/api/hydro?${new URLSearchParams({ lat: String(lat), lon: String(lon) })}`)

      ;(takePrefetched('hydro', url) ?? fetch(url, { signal: controller.signal }))
        .then((response) => {
          if (!response.ok) throw badAnswer(response)
          return response.json()
        })
        .then((hydro) => {
          if (controller.signal.aborted) return
          // The server's own time: a copy kept on the way must not pass for data from this moment.
          const payload = { ...hydro, updatedAt: hydro.updated ?? new Date().toISOString() }
          writeCache(key, payload)
          setState({ key, data: payload, loading: false, error: null })
        })
        .catch((fetchError) => {
          if (controller.signal.aborted) return
          setState({ key, data: readCache(key, OFFLINE_MAX_AGE_MS), loading: false, error: failureMessage(fetchError) })
        })
    }

    if (!readCache(key, SKIP_REVALIDATE_MS)) fetchData()

    const refresh = () => {
      if (document.visibilityState === 'visible') fetchData()
    }
    // A phone waking the page up hours later must not present the rivers of the morning.
    const onResume = () => {
      if (document.visibilityState !== 'visible' || readCache(key, FRESH_MS)) return
      setState({ key, data: readCache(key, OFFLINE_MAX_AGE_MS), loading: true, error: null })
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
    }
  }, [key, lat, lon])

  // Stations from the previous place are dropped while rendering, before the effect above runs.
  const { data, loading, error } =
    key && state.key === key ? state : { ...EMPTY_STATE, data: known, loading: location == null || (key != null && !known) }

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
