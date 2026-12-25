import { apiUrl } from './apiBase'

export const PREFETCH_MAX_AGE_MS = 60 * 1000

type Place = { lat: number; lon: number }

function homeAddress(location: Place, view: string, isFollowUp = false) {
  const params = new URLSearchParams({
    lat: Number(location.lat).toFixed(3),
    lon: Number(location.lon).toFixed(3),
    view,
    ...(isFollowUp && { wait: '1' }),
  })
  return apiUrl(`/api/home?${params}`)
}

/**
 * The inline head script repeats these two in plain JavaScript; a test compares the results.
 * `view` is always sent: without it the API serves pages that still read every hour as Prague time.
 * A follow-up lets the server wait for sources that were missing in the answer before; the script never sends one.
 */
export function homeUrl(location: Place, withSources = false, isFollowUp = false) {
  return homeAddress(location, withSources ? 'full' : 'compact', isFollowUp)
}

/** What the server can say without asking anybody. */
export function firstAnswerUrl(location: Place) {
  return homeAddress(location, 'quick')
}

/** The weather that has arrived before React started, or null. The request itself still waits to be taken. */
export function earlyAnswer(kind: 'home' | 'first', url: string) {
  const prefetched = typeof window === 'undefined' ? null : window.__prefetch?.[kind]
  if (prefetched?.url !== url || Date.now() - prefetched.at > PREFETCH_MAX_AGE_MS) return null
  return prefetched.answer ?? null
}
