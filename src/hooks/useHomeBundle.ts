import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { earlyHomeAnswer, homeUrl, prefetchHome, takePrefetched } from '@/lib/headPrefetch'
import {
  HOME_CACHE_KEY,
  INSTANT_MAX_AGE_MS,
  bundleAge,
  isSameCell,
  isSamePlace,
  locationKey,
  pickBundle,
  withClientMeta,
} from '../utils/homeBundles'
import { useWeatherStore } from '../store/weatherStore'
import { badAnswer, failureMessage } from '../utils/loadFailure'
import { nextRequest, retryAfterFailure } from '../utils/nextRequest'
import { untilAborted } from '../utils/untilAborted'
import { whenIdle } from '../utils/whenIdle'
import { readShowFieldSources } from './useShowFieldSources'

const OFFLINE_MAX_AGE_MS = 12 * 60 * 60 * 1000
const SKIP_REVALIDATE_MS = 60 * 1000
const REFRESH_INTERVAL_MS = 5 * 60 * 1000
/** The server answers within 8 s. A dead connection must not leave a skeleton, or numbers that quietly grow old. */
const REQUEST_TIMEOUT_MS = 20 * 1000
const MAX_RECENT_BUNDLES = 8
type HomeState = { key: string | null; bundle: any; loading: boolean; error: string | null }

const IDLE_STATE: HomeState = { key: null, bundle: null, loading: true, error: null }
const recentBundles = new Map<string, any>()

function readStoredBundle() {
  try {
    return JSON.parse(localStorage.getItem(HOME_CACHE_KEY) as string)
  } catch {
    return null
  }
}

function readKnownBundle(location, maxAgeMs) {
  if (typeof window === 'undefined') return null
  return pickBundle([...recentBundles.values(), readStoredBundle()], location, maxAgeMs)
}

/** What the head script wrote into the page. The first render has to show the same, without a skeleton in between. */
function readEarlyBundle(location, withSources) {
  const answer = earlyHomeAnswer(homeUrl(location, withSources))
  return answer?.body?.consensus ? withClientMeta(answer.body, answer.headers, answer.receivedAt) : null
}

/** The place's time zone, if its weather has been loaded on this device; undefined means the device's own. */
export function knownTimeZone(location): string | undefined {
  return readKnownBundle(location, Infinity)?.weather?.timezone
}

function persistBundle(bundle) {
  try {
    localStorage.setItem(HOME_CACHE_KEY, JSON.stringify(bundle))
  } catch {
    localStorage.removeItem(HOME_CACHE_KEY)
  }
}

function rememberBundle(key, bundle) {
  recentBundles.delete(key)
  recentBundles.set(key, bundle)
  if (recentBundles.size > MAX_RECENT_BUNDLES) recentBundles.delete(recentBundles.keys().next().value as string)
  whenIdle(() => persistBundle(bundle))
}

function needsRevalidation(bundle, location, withSources) {
  if (!bundle || bundle.partial || bundle.stale || bundle.stationsMissing || bundle.warningsMissing) return true
  if (withSources && bundle.forecast) return true
  return !isSameCell(bundle, location) || bundleAge(bundle) >= SKIP_REVALIDATE_MS
}

/**
 * To be called right before a place is set. Rendering the page for it takes a phone some hundred milliseconds, and the
 * request need not wait for them. Only a choice that is made is worth it: each place costs about 30 calls to providers.
 */
export function loadChosenPlace(location) {
  // The other pages do not show the weather, and choosing the same place again changes nothing.
  if (window.location.pathname !== '/' || locationKey(location) === locationKey(useWeatherStore.getState().location)) return
  const withSources = readShowFieldSources()
  const known = readKnownBundle(location, INSTANT_MAX_AGE_MS)
  if (needsRevalidation(known, location, withSources)) prefetchHome(homeUrl(location, withSources))
}

const emptyConsensus = () => ({
  consensus: null,
  sources: [],
  divergence: 0,
  confidence: 'low',
  forecastSeries: [],
  currentRain: null,
  precipitationGroups: null,
})

async function requestHome(url, signal) {
  const started = takePrefetched('home', url)
  const prefetched = started && (await untilAborted(started.catch(() => null), signal))
  return prefetched?.ok ? prefetched : fetch(url, { signal })
}

async function fetchHomeBundle(location, { withSources, isFollowUp }, signal) {
  const response = await requestHome(homeUrl(location, withSources, isFollowUp), signal)
  if (!response.ok) throw badAnswer(response)
  const payload = await untilAborted(response.json(), signal)
  return withClientMeta(payload, response.headers)
}

/**
 * Single home request: weather + warnings + AQI + full consensus.
 * Requests are strictly latest-wins, and what is on screen always belongs to the current place.
 *
 * localStorage is only read after hydration so SSR HTML matches the first client paint.
 */
export function useHomeBundle(location, { withSources = false } = {}) {
  const key = locationKey(location)
  const [state, setState] = useState<HomeState>(IDLE_STATE)
  const locationRef = useRef(location)
  locationRef.current = location
  const requestRef = useRef<AbortController | null>(null)
  const retryRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key is the position the bundle is for
  const early = useMemo(() => (key ? readEarlyBundle(location, withSources) : null), [key])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const instant = useMemo(() => early ?? (key ? readKnownBundle(location, INSTANT_MAX_AGE_MS) : null), [early, key])

  // Derived while rendering, not in an effect: a bundle for another place must not survive one frame.
  const visible: HomeState =
    state.key === key || (state.bundle && isSamePlace(state.bundle, location))
      ? state
      : { key, bundle: instant, loading: !instant, error: null }
  const visibleRef = useRef(visible)
  visibleRef.current = visible

  const loadRef = useRef<(target, options?: { isFollowUp?: boolean }) => Promise<void>>(() => Promise.resolve())

  const accept = useCallback((targetKey, payload, isFollowUp) => {
    rememberBundle(targetKey, payload)
    setState({ key: targetKey, bundle: payload, loading: false, error: null })
    const next = nextRequest(payload, isFollowUp)
    if (!next) return
    retryRef.current = setTimeout(() => {
      if (next.isFollowUp || document.visibilityState === 'visible') void loadRef.current(locationRef.current, next)
    }, next.afterMs)
  }, [])

  const load = useCallback((target, { isFollowUp = false, earlierFailures = 0 } = {}) => {
    const targetKey = locationKey(target)
    if (!targetKey) return Promise.resolve()

    requestRef.current?.abort()
    clearTimeout(retryRef.current)
    const controller = new AbortController()
    requestRef.current = controller
    let timedOut = false
    const timeout = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, REQUEST_TIMEOUT_MS)

    return fetchHomeBundle(target, { withSources, isFollowUp }, controller.signal)
      .then((payload) => {
        if (!controller.signal.aborted) accept(targetKey, payload, isFollowUp)
      })
      .catch((fetchError) => {
        // The name of the error says nothing: browsers disagree on what an aborted request rejects with.
        if (requestRef.current !== controller) return
        setState({
          key: targetKey,
          bundle: readKnownBundle(target, OFFLINE_MAX_AGE_MS),
          loading: false,
          error: timedOut ? 'Server neodpověděl včas.' : failureMessage(fetchError),
        })
        const afterMs = retryAfterFailure(earlierFailures)
        if (afterMs === null) return
        retryRef.current = setTimeout(() => {
          if (document.visibilityState === 'visible') void load(locationRef.current, { earlierFailures: earlierFailures + 1 })
        }, afterMs)
      })
      .finally(() => clearTimeout(timeout))
  }, [accept, withSources])
  loadRef.current = load

  useEffect(() => {
    if (!key) return undefined
    setState({ ...visibleRef.current, key })
    // Taking the request makes sure that its answer counts once: a later run of this effect wants a new one.
    if (early && takePrefetched('home', homeUrl(locationRef.current, withSources))) accept(key, early, false)
    else if (needsRevalidation(visibleRef.current.bundle, locationRef.current, withSources)) void load(locationRef.current)
    return () => {
      const request = requestRef.current
      requestRef.current = null
      request?.abort()
      clearTimeout(retryRef.current)
    }
  }, [accept, early, key, load, withSources])

  useEffect(() => {
    if (!key) return undefined

    const refreshInBackground = () => {
      if (document.visibilityState === 'visible') void load(locationRef.current)
    }
    const interval = setInterval(refreshInBackground, REFRESH_INTERVAL_MS)

    // A phone waking the PWA up hours later must not present yesterday's numbers as "now".
    const onResume = () => {
      if (document.visibilityState !== 'visible') return
      const { bundle, error } = visibleRef.current
      const stale = bundleAge(bundle) >= REFRESH_INTERVAL_MS
      if (!stale && !error && !bundle?.stationsMissing && !bundle?.warningsMissing) return
      if (stale) setState({ key, bundle: null, loading: true, error: null })
      void load(locationRef.current)
    }
    document.addEventListener('visibilitychange', onResume)
    window.addEventListener('online', onResume)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onResume)
      window.removeEventListener('online', onResume)
    }
  }, [key, load])

  const refresh = useCallback(() => load(locationRef.current), [load])

  const { bundle, loading, error } = visible
  const consensus = useMemo(
    () => ({
      ...(bundle?.consensus || emptyConsensus()),
      currentRain: bundle?.consensus?.currentRain ?? null,
      loading,
      error,
    }),
    [bundle, loading, error],
  )

  return {
    loading,
    error,
    // Within five minutes the page calls data current, so one failed request more says nothing about them.
    offline: Boolean(error && bundle) && bundleAge(bundle) >= INSTANT_MAX_AGE_MS,
    weather: bundle?.weather ?? null,
    weatherUpdatedAt: bundle?.updatedAt ?? null,
    warnings: bundle?.warnings ?? [],
    warningsAttribution: bundle?.warningsAttribution ?? null,
    warningsMissing: Boolean(bundle?.warningsMissing),
    aqi: bundle?.aqi ?? null,
    consensus,
    forecast: bundle?.forecast ?? null,
    radarRain: bundle?.radarRain ?? null,
    fallenRain: bundle?.fallenRain ?? null,
    mountains: bundle?.mountains ?? null,
    writtenForecast: bundle?.writtenForecast ?? [],
    normalMaxima: bundle?.normalMaxima ?? null,
    yesterday: bundle?.yesterday ?? null,
    river: bundle?.river ?? null,
    updatedAt: bundle?.updatedAt ?? null,
    clientMeta: bundle?.clientMeta ?? null,
    refresh,
  }
}
