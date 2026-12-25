import { distanceMeters } from './locationPolicy'

type Place = { lat?: number | null; lon?: number | null } | null | undefined

export const HOME_CACHE_KEY = 'smirkpocasi:last-home:v2'
/** Older data is never shown as current: skeleton until fresh numbers arrive. */
export const INSTANT_MAX_AGE_MS = 5 * 60 * 1000

/** GPS refining a position by a few hundred metres is still the same place: no skeleton flash. */
const SAME_PLACE_M = 2000
/** How old an answer can be when it arrives, by the API's own rules (handlers/home.ts). */
const MAX_FRESH_AGE_MS = 90 * 1000
const MAX_STALE_AGE_MS = 5 * 60 * 1000
/** Clocks are corrected by fractions of a second all the time. */
const CLOCK_JITTER_MS = 1000

export function locationKey(place: Place) {
  if (place?.lat == null || place?.lon == null) return null
  return `${Number(place.lat).toFixed(3)},${Number(place.lon).toFixed(3)}`
}

function bundlePlace(bundle) {
  return { lat: bundle?.requestLat, lon: bundle?.requestLon }
}

export function isSameCell(bundle, place: Place) {
  const key = locationKey(place)
  return key !== null && locationKey(bundlePlace(bundle)) === key
}

export function isSamePlace(bundle, place: Place) {
  const { lat, lon } = bundlePlace(bundle)
  if (lat == null || lon == null || place?.lat == null || place?.lon == null) return false
  return distanceMeters({ lat, lon }, { lat: place.lat, lon: place.lon }) < SAME_PLACE_M
}

/**
 * Measured on the server's clock, because the device's may be wrong by hours. When the header is not
 * readable, the API's own limits keep a wrong clock from making an answer look older or younger.
 */
function ageAtReceipt(payload, headers: Headers | undefined, receivedAt: number) {
  const updatedAt = Date.parse(payload?.updatedAt)
  const sentAt = Date.parse(headers?.get('Date') ?? '')
  if (Number.isFinite(sentAt)) return Math.max(0, sentAt + Number(headers?.get('Age') ?? 0) * 1000 - updatedAt)
  return Math.min(Math.max(0, receivedAt - updatedAt), payload?.stale ? MAX_STALE_AGE_MS : MAX_FRESH_AGE_MS)
}

export function withClientMeta(payload, headers?: Headers, now = Date.now()) {
  const receivedAt = new Date(now).toISOString()
  const serverHttpDate = headers?.get('Date') || null
  return {
    ...payload,
    clientMeta: {
      receivedAt,
      ageAtReceiptMs: ageAtReceipt(payload, headers, now),
      serverHttpDate,
      serverUpdatedAt: payload?.updatedAt || serverHttpDate || receivedAt,
    },
  }
}

/** Unknown counts as infinitely old: old weather must never pass for current. */
export function bundleAge(bundle, now = Date.now()) {
  const { receivedAt, ageAtReceiptMs } = bundle?.clientMeta ?? {}
  // Bundles stored by older versions know only the server's time.
  const known = Number.isFinite(ageAtReceiptMs)
  const elapsed = now - Date.parse(known ? receivedAt : bundle?.updatedAt)
  // A clock that went back says nothing about how much time has passed.
  if (!(elapsed >= -CLOCK_JITTER_MS)) return Infinity
  return Math.max(0, elapsed) + (known ? ageAtReceiptMs : 0)
}

/** The bundle for exactly this position, or else the youngest one from the same place. */
export function pickBundle(bundles, place: Place, maxAgeMs: number, now = Date.now()) {
  const usable = bundles
    .filter((bundle) => bundle?.consensus && isSamePlace(bundle, place) && bundleAge(bundle, now) < maxAgeMs)
    .sort((a, b) => bundleAge(a, now) - bundleAge(b, now))
  return usable.find((bundle) => isSameCell(bundle, place)) ?? usable[0] ?? null
}
