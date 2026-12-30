import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiUrl } from '@/lib/apiBase'
import { prefetchFirst, prefetchHome, takePrefetched } from '@/lib/headPrefetch'
import { earlyAnswer, firstAnswerUrl, homeUrl } from '@/lib/homeRequests'
import { saveOrForget } from '@/lib/saveOrForget'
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
import { homeFields, stageOfFirst, type HomeStage } from '../utils/homeFields'
import { OLDER_MAX_AGE_MS } from '../utils/olderForecast'
import { useWeatherStore } from '../store/weatherStore'
import { badAnswer, failureMessage } from '../utils/loadFailure'
import { nextRequest, retryAfterFailure } from '../utils/nextRequest'
import { untilAborted } from '../utils/untilAborted'
import { whenIdle } from '../utils/whenIdle'
import { readShowHourlyCalculations } from '@/lib/showFieldSources'

const SKIP_REVALIDATE_MS = 60 * 1000
const REFRESH_INTERVAL_MS = 5 * 60 * 1000
/** The server answers within 8 s. A dead connection must not leave the page waiting, or numbers that quietly grow old. */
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

/** What the page was drawn from before React started. The first render has to show the same. */
function readEarlyBundle(url: string, kind: 'home' | 'first' = 'home') {
  const answer = earlyAnswer(kind, url)
  return answer?.body?.consensus ? withClientMeta(answer.body, answer.headers, answer.receivedAt) : null
}

/** The place's time zone, if its weather has been loaded on this device; undefined means the device's own. */
export function knownTimeZone(location): string | undefined {
  return readKnownBundle(location, Infinity)?.weather?.timezone
}

function rememberBundle(key, bundle) {
  recentBundles.delete(key)
  recentBundles.set(key, bundle)
  if (recentBundles.size > MAX_RECENT_BUNDLES) recentBundles.delete(recentBundles.keys().next().value as string)
  whenIdle(() => saveOrForget(HOME_CACHE_KEY, bundle))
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
  const withSources = readShowHourlyCalculations()
  const known = readKnownBundle(location, INSTANT_MAX_AGE_MS)
  if (needsRevalidation(known, location, withSources)) prefetchHome(homeUrl(location, withSources))
  if (!readKnownBundle(location, OLDER_MAX_AGE_MS)) prefetchFirst(firstAnswerUrl(location))
}

async function requestHome(url, signal) {
  const started = takePrefetched('home', url)
  const prefetched = started && (await untilAborted(started.catch(() => null), signal))
  return prefetched?.ok ? prefetched : fetch(url, { signal })
}

function homeStreamUrl(location) {
  return apiUrl(`/api/home/stream?lat=${encodeURIComponent(location.lat)}&lon=${encodeURIComponent(location.lon)}`)
}

/**
 * Reads Server-Sent Events (`quick` -> `core` -> `full`) from `/api/home/stream`.
 * Returns `true` if a `full` payload arrived, `false` if the caller should fall back to standard JSON.
 */
async function streamHomeEvents(
  location,
  signal: AbortSignal,
  onStage: (event: 'quick' | 'core' | 'full', payload: any) => void,
) {
  const response = await fetch(homeStreamUrl(location), {
    signal,
    headers: { Accept: 'text/event-stream' },
  })
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    return false
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let gotFull = false
  let gotFailure = false

  while (!signal.aborted) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let boundary = buffer.indexOf('\n\n')
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      boundary = buffer.indexOf('\n\n')

      let eventName = ''
      let dataLine = ''
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim()
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim()
      }
      if (!dataLine) continue

      let payload: any
      try {
        payload = JSON.parse(dataLine)
      } catch {
        continue
      }

      if (eventName === 'failure') {
        gotFailure = true
        break
      }
      if (eventName === 'quick' || eventName === 'core' || eventName === 'full') {
        if (eventName === 'full') gotFull = true
        if (payload?.consensus) {
          onStage(eventName, withClientMeta(payload, response.headers))
        }
      }
    }
    if (gotFailure) break
  }

  if (gotFailure && !gotFull) return false
  return gotFull
}

async function fetchHomeBundle(location, { withSources, isFollowUp }, signal) {
  const response = await requestHome(homeUrl(location, withSources, isFollowUp), signal)
  if (!response.ok) throw badAnswer(response)
  const payload = await untilAborted(response.json(), signal)
  return withClientMeta(payload, response.headers)
}

async function fetchFirstAnswer(location, signal) {
  const url = firstAnswerUrl(location)
  const response = await untilAborted(takePrefetched('first', url) ?? fetch(url, { signal }), signal)
  if (!response.ok) throw badAnswer(response)
  const payload = await untilAborted(response.json(), signal)
  return payload?.consensus ? withClientMeta(payload, response.headers) : null
}

/**
 * What the server can say about a place at once, from the data it holds for the whole country. It bridges the seconds
 * in which the full answer collects twenty sources, and stays when that one fails. It ages like any other answer, and
 * a page that wakes up after hours asks for a new one.
 */
function useFirstAnswer(location, key: string | null, isWanted: boolean) {
  const [answer, setAnswer] = useState<{ key: string; bundle: any } | null>(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key is the position the answer is for
  const early = useMemo(() => (key ? readEarlyBundle(firstAnswerUrl(location), 'first') : null), [key])
  const known = answer?.key === key ? answer.bundle : early
  const isMissing = !known || bundleAge(known) >= INSTANT_MAX_AGE_MS

  useEffect(() => {
    if (!key || !isWanted || !isMissing) return undefined
    const controller = new AbortController()
    fetchFirstAnswer(location, controller.signal)
      .then((bundle) => {
        if (!controller.signal.aborted && bundle) setAnswer({ key, bundle })
      })
      // The full answer is on its way and says what is wrong when it fails too.
      .catch(() => {})
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  }, [key, isWanted, isMissing])

  return known
}

/**
 * Single home request: weather + warnings + AQI + full consensus. Until its answer comes, `stage` says what stands in
 * for it: a forecast from the last hours, or the first answer of the server.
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
  const early = useMemo(() => (key ? readEarlyBundle(homeUrl(location, withSources)) : null), [key])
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

    const canStream = !isFollowUp && !withSources && typeof ReadableStream !== 'undefined'

    const runRequest = async () => {
      const prefetched = takePrefetched('home', homeUrl(target, withSources))
      if (prefetched) {
        const response = await untilAborted(prefetched.catch(() => null), controller.signal)
        if (response?.ok) {
          const payload = await untilAborted(response.json(), controller.signal)
          if (!controller.signal.aborted) accept(targetKey, withClientMeta(payload, response.headers), isFollowUp)
          return
        }
      }

      if (canStream) {
        try {
          const finished = await streamHomeEvents(target, controller.signal, (event, payload) => {
            if (controller.signal.aborted) return
            if (event === 'full') {
              accept(targetKey, payload, false)
            } else {
              // Intermediate `quick` / `core` frames paint immediately without persisting partial data as final.
              setState((prev) => {
                // Keep a complete forecast visible during refresh, including its warnings and sources.
                if (prev.key === targetKey && prev.bundle && !prev.bundle.quick && (!prev.loading || event === 'quick')) return prev
                return { key: targetKey, bundle: payload, loading: true, error: null }
              })
            }
          })
          if (finished || controller.signal.aborted) return
        } catch {
          if (controller.signal.aborted) return
        }
      }
      const payload = await fetchHomeBundle(target, { withSources, isFollowUp }, controller.signal)
      if (!controller.signal.aborted) accept(targetKey, payload, isFollowUp)
    }

    return runRequest()
      .catch((fetchError) => {
        // The name of the error says nothing: browsers disagree on what an aborted request rejects with.
        if (requestRef.current !== controller) return
        setState({
          key: targetKey,
          bundle: readKnownBundle(target, OLDER_MAX_AGE_MS),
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
  const isWaiting = loading && !bundle
  const older = useMemo(() => (isWaiting && key ? readKnownBundle(locationRef.current, OLDER_MAX_AGE_MS) : null), [isWaiting, key])
  const first = useFirstAnswer(location, key, !bundle && !older)
  const standIn = older ?? (first && bundleAge(first) < OLDER_MAX_AGE_MS ? first : null)
  const shown = bundle ?? standIn
  const fields = useMemo(() => homeFields(shown), [shown])
  const stage = stageOf({ bundle, standIn, isWaiting, hasFailed: Boolean(error) })

  return { ...fields, stage, error, refresh }
}

/** Within five minutes the page calls data current, so one failed request more says nothing about them. */
export function stageOf({ bundle, standIn, isWaiting, hasFailed }): HomeStage {
  const isCurrent = (answer) => bundleAge(answer) < INSTANT_MAX_AGE_MS
  if (bundle) return hasFailed && !isCurrent(bundle) ? 'offline' : 'ready'
  if (!standIn) return isWaiting ? 'blank' : 'failed'
  if (!isCurrent(standIn)) return isWaiting ? 'older' : 'offline'
  const stage = stageOfFirst(standIn)
  return stage === 'first' && !isWaiting ? 'rough' : stage
}
