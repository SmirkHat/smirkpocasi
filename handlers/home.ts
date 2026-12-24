import weatherHandler from './weather'
import warningsHandler from './warnings'
import chmiAqiHandler, { airQualityClass } from './chmi-aqi'
import { parseCoordinates } from './coordinates'
import { fetchAQI } from '../src/api/aqi'
import { normalizeOpenWeatherMapPollution } from '../src/api/normalizers/openweathermap'
import { buildServerConsensus, withTimeout } from '../src/server/fetchProvidersServer'
import { runLegacyHandler, runLegacyJson } from '../src/server/runLegacyHandler'
import { expiresAfter, sharedRun, untilNextOpenMeteoStep } from '../src/server/sharedRuns'
import { compactHomeBundle } from '../src/utils/compactHome'
import { numberOrNull } from '../src/utils/weatherMath'
import openweathermapHandler from './openweathermap'

const MEMORY_TTL_MS = 90_000
const STALE_TTL_MS = 5 * 60_000
const MAX_CACHED_BUNDLES = 100
// These answer quickly when healthy; a stuck upstream must not hold the whole page.
const OPTIONAL_BUDGET_MS = 1500
const UPSTREAM_TIMEOUT_MS = 6000
// CAMS and OpenWeatherMap both publish air quality by the hour.
const AIR_QUALITY_CACHE_MS = 15 * 60_000
const cache = new Map()
const inFlight = new Map()
const compactViews = new WeakMap()

function cacheKey(lat, lon) {
  return `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`
}

/** What is left of the bundle's own five minutes, so no cache in between can stretch them. */
function sharedCacheControl(ageMs) {
  const freshSeconds = Math.floor((MEMORY_TTL_MS - ageMs) / 1000)
  if (freshSeconds < 1) return 'no-store'
  return `public, s-maxage=${freshSeconds}, stale-while-revalidate=${(STALE_TTL_MS - MEMORY_TTL_MS) / 1000}`
}

function rememberBundle(key, payload) {
  const now = Date.now()
  for (const [entryKey, entry] of cache) {
    if (now - entry.at >= STALE_TTL_MS) cache.delete(entryKey)
  }
  while (cache.size >= MAX_CACHED_BUNDLES) cache.delete(cache.keys().next().value)
  cache.set(key, { at: now, payload })
}

function inCzechia(lat, lon) {
  return lat >= 48.3 && lat <= 51.2 && lon >= 11.8 && lon <= 19.1
}

function idwMean(stations, key, power = 2) {
  let numerator = 0
  let denominator = 0
  for (const reading of stations || []) {
    // Number(null) is 0, and most stations do not measure every pollutant.
    const value = numberOrNull(reading?.[key])
    const distanceKm = numberOrNull(reading?.station?.distanceKm)
    if (value === null || distanceKm === null) continue
    const weight = 1 / Math.max(distanceKm, 0.5) ** power
    numerator += value * weight
    denominator += weight
  }
  return denominator > 0 ? numerator / denominator : null
}

function nearestDistanceKm(stations) {
  const distances = (stations || [])
    .map((reading) => numberOrNull(reading?.station?.distanceKm))
    .filter((distanceKm) => distanceKm !== null)
  return distances.length ? Math.min(...distances) : null
}

function chmiBlendWeight(nearestKm) {
  if (!Number.isFinite(nearestKm)) return 0
  if (nearestKm <= 5) return 0.8
  if (nearestKm <= 15) return 0.65
  if (nearestKm <= 35) return 0.5
  if (nearestKm <= 60) return 0.35
  return 0.2
}

function blendNumber(chmiValue, openValue, chmiWeight) {
  const hasChmi = Number.isFinite(chmiValue)
  const hasOpen = Number.isFinite(openValue)
  if (hasChmi && hasOpen) return chmiValue * chmiWeight + openValue * (1 - chmiWeight)
  if (hasChmi) return chmiValue
  if (hasOpen) return openValue
  return null
}

function meanModels(...values) {
  const finite = values.filter((value) => Number.isFinite(value))
  if (!finite.length) return null
  return finite.reduce((sum, value) => sum + value, 0) / finite.length
}

function round(value, digits = 0) {
  if (value == null || !Number.isFinite(value)) return null
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export function aggregateAqi(chmiPayload, openPayload, owmPayload) {
  const stations = chmiPayload?.stations || []
  const nearestKm = nearestDistanceKm(stations)
  const chmiWeight = chmiBlendWeight(nearestKm)
  const chmi = {
    aqi: idwMean(stations, 'aqi'),
    // Class 0 means incomplete data, so averaging it in would make the air look cleaner than measured.
    indexValue: idwMean(stations.filter((reading) => reading.indexValue > 0), 'indexValue'),
    pm10: idwMean(stations, 'pm10'),
    pm25: idwMean(stations, 'pm25'),
    no2: idwMean(stations, 'no2'),
    o3: idwMean(stations, 'o3'),
    so2: idwMean(stations, 'so2'),
  }
  const model = {
    aqi: openPayload?.aqi ?? null,
    pm10: meanModels(openPayload?.pm10, owmPayload?.pm10),
    pm25: meanModels(openPayload?.pm25, owmPayload?.pm25),
    no2: meanModels(openPayload?.no2, owmPayload?.no2),
    o3: meanModels(openPayload?.o3, owmPayload?.o3),
    so2: meanModels(openPayload?.so2, owmPayload?.so2),
  }
  const indexValue = chmi.indexValue
  const indexMeta = indexValue == null ? null : airQualityClass(Math.round(indexValue))
  const sources = []
  if (stations.length) sources.push('ČHMÚ')
  if (openPayload) sources.push('Open-Meteo CAMS')
  if (owmPayload) sources.push('OpenWeatherMap')

  return {
    aqi: round(blendNumber(chmi.aqi, model.aqi, chmiWeight)),
    indexValue: indexValue != null ? round(indexValue, 2) : null,
    indexLevel: indexMeta?.level ?? null,
    label: indexMeta?.label ?? null,
    pm10: round(blendNumber(chmi.pm10, model.pm10, chmiWeight), 1),
    pm25: round(blendNumber(chmi.pm25, model.pm25, chmiWeight), 1),
    no2: round(blendNumber(chmi.no2, model.no2, chmiWeight), 1),
    o3: round(blendNumber(chmi.o3, model.o3, chmiWeight), 1),
    so2: round(blendNumber(chmi.so2, model.so2, chmiWeight), 1),
    updatedAt: openPayload?.updatedAt || owmPayload?.updatedAt || chmiPayload?.updatedAt || null,
    attribution: sources.length ? `Data: ${sources.join(' + ')}` : null,
    nearestKm: nearestKm != null ? round(nearestKm, 1) : null,
  }
}

function openMeteoBaseline(location, query) {
  const run = () => withTimeout(runLegacyJson(weatherHandler, query), UPSTREAM_TIMEOUT_MS, 'Weather')
  return sharedRun('weather', location, run, untilNextOpenMeteoStep)
}

function camsAirQuality(location) {
  const run = () => withTimeout(fetchAQI(location.lat, location.lon), UPSTREAM_TIMEOUT_MS, 'CAMS AQI')
  return sharedRun('cams-aqi', location, run, expiresAfter(AIR_QUALITY_CACHE_MS))
}

function openWeatherMapPollution(location, query) {
  const run = async () => {
    const pending = runLegacyHandler(openweathermapHandler, { ...query, parts: 'pollution' })
    const result = await withTimeout(pending, UPSTREAM_TIMEOUT_MS, 'OWM pollution')
    const body = result.ok ? result.body : null
    if (!body || typeof body !== 'object' || !('pollution' in body)) return null
    return normalizeOpenWeatherMapPollution(body.pollution)
  }
  return sharedRun('owm-pollution', location, run, expiresAfter(AIR_QUALITY_CACHE_MS))
}

async function buildHomeBundle(lat, lon) {
  const location = { lat, lon }
  const query = { lat: String(lat), lon: String(lon) }
  let optionalMissing = false
  const optional = <T,>(promise: Promise<T>, label: string): Promise<T | null> =>
    withTimeout(promise, OPTIONAL_BUDGET_MS, label).catch(() => {
      optionalMissing = true
      return null
    })

  const [weather, warnings, consensus, chmiAqi, openAqi, owmPollution] = await Promise.all([
    optional(openMeteoBaseline(location, query), 'Weather'),
    optional(runLegacyJson(warningsHandler, query) as Promise<any>, 'Warnings'),
    buildServerConsensus(location),
    inCzechia(lat, lon)
      ? optional(runLegacyJson(chmiAqiHandler, query), 'ČHMÚ AQI')
      : Promise.resolve(null),
    optional(camsAirQuality(location), 'CAMS AQI'),
    optional(openWeatherMapPollution(location, query), 'OWM pollution'),
  ])

  // One missing Open-Meteo answer must not blank the page while other models have a forecast.
  if (!weather && !Number.isFinite(consensus.consensus?.temperature)) throw new Error('Weather unavailable')

  return {
    weather,
    warnings: warnings?.warnings || [],
    warningsAttribution: warnings?.attribution || null,
    aqi: aggregateAqi(chmiAqi, openAqi, owmPollution),
    consensus,
    partial: optionalMissing || consensus.partial,
    requestLat: lat,
    requestLon: lon,
    updatedAt: new Date().toISOString(),
  }
}

/** Merging every hour of every model takes about 10 ms, so each bundle is merged once. */
function compactView(bundle) {
  let compact = compactViews.get(bundle)
  if (!compact) {
    compact = compactHomeBundle(bundle)
    compactViews.set(bundle, compact)
  }
  return compact
}

function refreshHomeBundle(key, lat, lon) {
  let pending = inFlight.get(key)
  if (pending) return pending

  pending = buildHomeBundle(lat, lon)
    .then((payload) => {
      if (!payload.partial) rememberBundle(key, payload)
      return payload
    })
    .finally(() => inFlight.delete(key))
  inFlight.set(key, pending)
  return pending
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  if (req.method === 'OPTIONS') return res.status(204).end()

  const place = parseCoordinates(req.query)
  if (!place) return res.status(400).json({ error: 'Chybí platné lat nebo lon.' })
  const { lat, lon } = place

  const view = req.query.view === 'compact' ? compactView : (bundle) => bundle
  const key = cacheKey(lat, lon)
  const cached = cache.get(key)
  const cacheAge = cached ? Date.now() - cached.at : Number.POSITIVE_INFINITY
  if (cached && cacheAge < MEMORY_TTL_MS) {
    res.setHeader('Cache-Control', sharedCacheControl(cacheAge))
    res.setHeader('X-Home-Cache', 'HIT')
    return res.status(200).json(view(cached.payload))
  }

  if (cached && cacheAge < STALE_TTL_MS) {
    void refreshHomeBundle(key, lat, lon).catch(() => undefined)
    // The client asks again in a moment for the refreshed copy, so this one must not stay on a CDN.
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Home-Cache', 'STALE')
    return res.status(200).json({ ...view(cached.payload), stale: true })
  }

  try {
    const payload = await refreshHomeBundle(key, lat, lon)
    if (payload.partial) {
      // The client asks again in a moment and must not get this incomplete copy back from a CDN.
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Home-Cache', 'PARTIAL')
      return res.status(200).json(view(payload))
    }
    res.setHeader('Cache-Control', sharedCacheControl(0))
    res.setHeader('X-Home-Cache', 'MISS')
    return res.status(200).json(view(payload))
  } catch (error) {
    // A bundle past its five minutes stays unused: the client keeps its own copy and labels it as offline data.
    return res.status(502).json({
      error: 'Home bundle failed.',
      detail: error instanceof Error ? error.message : String(error),
    })
  }
}
