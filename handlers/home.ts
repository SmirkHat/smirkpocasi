import weatherHandler from './weather'
import warningsHandler, { warningsAtHand } from './warnings'
import { slovakBorderAt, slovakBorderAtHand } from './shmuBorder'
import chmiAqiHandler, { airQualityAtHand, airQualityClass } from './chmi-aqi'
import { inCzechia, parseCoordinates, usesPragueTime } from './coordinates'
import { locateVisitor } from './geo'
import { floodForecastNearby } from './hydro'
import { fetchAQI } from '../src/api/aqi'
import { openMeteoCurrentUntil } from '../src/api/normalizers/openmeteo'
import { currentUntil } from '../src/api/normalizers/currentUntil'
import { normalizeOpenWeatherMapPollution } from '../src/api/normalizers/openweathermap'
import { normalMaximaAt } from '../src/server/climateNormals'
import { buildServerConsensus, withTimeout } from '../src/server/fetchProvidersServer'
import { fallenRainAt } from '../src/server/fallenRain'
import { rememberElevation } from '../src/server/placeElevation'
import { weatherArrival, weatherAtHand } from '../src/server/quickHome'
import { radarRainAhead, radarRainAheadAtHand } from '../src/server/radarRain'
import { runLegacyHandler, runLegacyJson } from '../src/server/runLegacyHandler'
import { expiresAfter, sharedRun, untilNextOpenMeteoStep } from '../src/server/sharedRuns'
import { mountainFiles, mountainFilesAtHand, mountainReport } from '../src/server/mountains'
import { currentSpaceWeather, spaceWeatherAtHand } from '../src/server/spaceWeather'
import { writtenForecastAt } from '../src/server/writtenForecast'
import { compactHomeBundle } from '../src/utils/compactHome'
import { newestDownloadAt } from '../src/utils/consensusCore'
import { numberOrNull, parsePragueTime } from '../src/utils/weatherMath'
import openweathermapHandler from './openweathermap'

const MEMORY_TTL_MS = 90_000
const STALE_TTL_MS = 5 * 60_000
// As long as a failed source is remembered. Any longer, and the page would miss it after it has recovered.
const WITHOUT_SOURCE_TTL_MS = 45_000
const MAX_CACHED_BUNDLES = 100
// These answer quickly when healthy; a stuck upstream must not hold the whole page.
const OPTIONAL_BUDGET_MS = 1500
const UPSTREAM_TIMEOUT_MS = 6000
// CAMS and OpenWeatherMap both publish air quality by the hour.
const AIR_QUALITY_CACHE_MS = 15 * 60_000
const AIR_QUALITY_CURRENT_HOURS = 3
const NOT_CONFIGURED = 501
// The client asks again 2.5 s after an incomplete or older answer. By then waiting a little longer pays off.
const FOLLOW_UP_AFTER_MS = 2000
// Pages from before `wait` do not say that they ask again. The request may as well be somebody else's first one.
const UNANNOUNCED_WAIT_MS = 3000
// Longer than any build may take, so a build past this belongs to a host that slept in the meantime.
const SHARE_UNFINISHED_MS = 20_000
/**
 * A quick answer is there to be on the page before anything else, so it waits only on a server that has just started, and
 * no longer than anybody notices.
 */
const QUICK_WAIT_MS = 200
/** The lookup of an address took 90 to 220 ms. A late one is not lost: `/api/geo` finds it finished. */
const LOCATE_WAIT_MS = 600
/** Short, because the page asks for the whole answer at the same time, and the next visitor should get that one. */
const QUICK_SHARED_S = 30
const cache = new Map()
const inFlight = new Map()
const completions = new Map()
const compactViews = new WeakMap()

function cacheKey(lat, lon) {
  return `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`
}

function lacksSource(payload) {
  return payload.stationsMissing || payload.sideSourceFailed
}

function freshFor(payload) {
  return lacksSource(payload) ? WITHOUT_SOURCE_TTL_MS : MEMORY_TTL_MS
}

/** Without ČHMÚ the current temperature is worse, so that bundle is not shown again even for a moment. */
function usableFor(payload) {
  return payload.stationsMissing ? WITHOUT_SOURCE_TTL_MS : STALE_TTL_MS
}

/** What is left of the bundle's own five minutes, so no cache in between can stretch them. */
function sharedCacheControl(ageMs, payload) {
  const freshSeconds = Math.floor((freshFor(payload) - ageMs) / 1000)
  if (freshSeconds < 1) return 'no-store'
  if (lacksSource(payload)) return `public, s-maxage=${freshSeconds}`
  return `public, s-maxage=${freshSeconds}, stale-while-revalidate=${(STALE_TTL_MS - MEMORY_TTL_MS) / 1000}`
}

/** Infinite for a time in the future: a clock set back must not make old weather look fresh. */
function ageOf(at) {
  const age = Date.now() - at
  return age >= 0 ? age : Number.POSITIVE_INFINITY
}

/** `at` is when the build started. A build that finishes late must not replace a newer one. */
function rememberBundle(key, payload, at) {
  for (const [entryKey, entry] of cache) {
    if (ageOf(entry.at) >= STALE_TTL_MS) cache.delete(entryKey)
  }
  if (ageOf(at) >= STALE_TTL_MS || cache.get(key)?.at > at) return
  while (cache.size >= MAX_CACHED_BUNDLES) cache.delete(cache.keys().next().value)
  cache.set(key, { at, payload })
}

/** Yesterday's forecast next to its outcome. Only a host that runs the benchmark knows it, and the page does without. */
async function yesterdayNear(place) {
  if (!process.env.BENCHMARK_DATA_DIR) return null
  try {
    const { benchmarkDatabase } = await import('../src/server/benchmark/collector')
    const { yesterdayCheck } = await import('../src/server/benchmark/yesterday')
    const { db } = benchmarkDatabase()
    return db && yesterdayCheck(db, place, Date.now())
  } catch (error) {
    console.error('[home] yesterday', error instanceof Error ? error.message : error)
    return null
  }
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
    // Both are CAMS estimates. They must not be added to the measured PM10.
    dust: openPayload?.dust >= 0 ? round(openPayload.dust, 1) : null,
    wildfirePm10: openPayload?.wildfirePm10 >= 0 ? round(openPayload.wildfirePm10, 1) : null,
    pm25: round(blendNumber(chmi.pm25, model.pm25, chmiWeight), 1),
    no2: round(blendNumber(chmi.no2, model.no2, chmiWeight), 1),
    o3: round(blendNumber(chmi.o3, model.o3, chmiWeight), 1),
    so2: round(blendNumber(chmi.so2, model.so2, chmiWeight), 1),
    pollen: openPayload?.pollen ?? null,
    updatedAt: openPayload?.updatedAt || owmPayload?.updatedAt || chmiPayload?.updatedAt || null,
    attribution: sources.length ? `Data: ${sources.join(' + ')}` : null,
    nearestKm: nearestKm != null ? round(nearestKm, 1) : null,
  }
}

/** Never newer than the newest data in the answer: during an outage it is built from copies that are left in memory. */
function dataTime(startedAt, consensus, weather) {
  const downloads = [newestDownloadAt(consensus.sources), Date.parse(weather?.fetchedAt)].filter(Number.isFinite)
  return Math.min(startedAt, downloads.length ? Math.max(...downloads) : startedAt)
}

/** A service that stopped renewing its data still answers. Such an answer counts as a failure, or it would pass for today's. */
function whileCurrent(payload, until) {
  if (until !== null && Date.now() > until) throw new Error('The data are out of date.')
  return payload
}

function openMeteoBaseline(location, query): Promise<any> {
  const run = async () => {
    const weather = await withTimeout(runLegacyJson(weatherHandler, query), UPSTREAM_TIMEOUT_MS, 'Weather')
    return whileCurrent(weather, openMeteoCurrentUntil(weather))
  }
  return sharedRun(`weather-${query.timezone ?? 'local'}`, location, run, untilNextOpenMeteoStep)
}

function camsAirQuality(location) {
  const run = async () => {
    const air = await withTimeout(fetchAQI(location.lat, location.lon), UPSTREAM_TIMEOUT_MS, 'CAMS AQI')
    return whileCurrent(air, currentUntil(parsePragueTime(air?.updatedAt).getTime() / 1000, AIR_QUALITY_CURRENT_HOURS))
  }
  return sharedRun('cams-aqi', location, run, expiresAfter(AIR_QUALITY_CACHE_MS))
}

/** No station within reach is an answer, not a source that is missing: such a page would never count as complete. */
async function chmiAirQuality(query) {
  const result = await runLegacyHandler(chmiAqiHandler, query)
  if (result.status === 404) return null
  if (!result.ok) throw new Error(`ČHMÚ air quality answered ${result.status}`)
  return result.body
}

function openWeatherMapPollution(location, query) {
  const run = async () => {
    const pending = runLegacyHandler(openweathermapHandler, { ...query, parts: 'pollution' })
    const result = await withTimeout(pending, UPSTREAM_TIMEOUT_MS, 'OWM pollution')
    if (result.status === NOT_CONFIGURED) return null
    if (!result.ok) throw new Error(`Air pollution answered ${result.status}`)
    const { body } = result
    if (!body || typeof body !== 'object' || !('pollution' in body)) return null
    const air = normalizeOpenWeatherMapPollution(body.pollution)
    return whileCurrent(air, currentUntil(air?.updatedAt, AIR_QUALITY_CURRENT_HOURS))
  }
  return sharedRun('owm-pollution', location, run, expiresAfter(AIR_QUALITY_CACHE_MS))
}

async function buildHomeBundle(lat, lon, { patient = false, waitedMs = 0, onCore = undefined }: { patient?: boolean; waitedMs?: number; onCore?: (payload: any) => void } = {}) {
  const startedAt = Date.now()
  const location = { lat, lon }
  const query = { lat: String(lat), lon: String(lon) }
  let sideSourceLate = false
  let sideSourceFailed = false
  // Asking again helps only for a late source. A failed one is remembered for 45 s and would fail again.
  const optional = <T,>(promise: Promise<T>, label: string): Promise<T | null> => {
    const answer = promise.catch(() => {
      sideSourceFailed = true
      return null
    })
    return withTimeout(answer, patient ? UPSTREAM_TIMEOUT_MS : OPTIONAL_BUDGET_MS, label).catch(() => {
      if (patient) sideSourceFailed = true
      else sideSourceLate = true
      return null
    })
  }
  const isCzech = inCzechia(lat, lon)
  let latestWeather: any = null
  let earlyConsensus: any = null
  let coreSent = false
  const tryEmitCore = () => {
    if (!onCore || coreSent || !earlyConsensus) return
    if (!latestWeather && !usesPragueTime(lat, lon)) return
    if (!Number.isFinite(earlyConsensus.consensus?.temperature)) return
    coreSent = true
    const warningsNow = isCzech ? warningsAtHand(lat, lon) : null
    const aqiNow = isCzech ? airQualityAtHand(lat, lon) : null
    onCore(
      compactHomeBundle({
        weather: latestWeather,
        warnings: warningsNow?.warnings ?? [],
        warningsAttribution: warningsNow?.attribution ?? null,
        warningsMissing: isCzech && !warningsNow,
        slovakBorder: slovakBorderAtHand(lat, lon),
        aqi: aqiNow && aggregateAqi(aqiNow, null, null),
        consensus: earlyConsensus,
        radarRain: radarRainAheadAtHand(lat, lon),
        fallenRain: null,
        mountains: isCzech ? mountainReport(mountainFilesAtHand(Date.now()), { lat, lon, elevation: latestWeather?.elevation }, earlyConsensus.consensus) : null,
        writtenForecast: null,
        normalMaxima: normalMaximaAt(lat, lon, latestWeather?.elevation),
        yesterday: null,
        river: null,
        spaceWeather: spaceWeatherAtHand(),
        partial: true,
        sideSourceFailed: false,
        stationsMissing: earlyConsensus.stationsMissing,
        requestLat: lat,
        requestLon: lon,
        updatedAt: new Date(dataTime(startedAt, earlyConsensus, latestWeather)).toISOString(),
      }),
    )
  }

  const weatherPromise = optional(openMeteoBaseline(location, query), 'Weather').then((result) => {
    latestWeather = result
    tryEmitCore()
    return result
  })

  const [weather, warnings, consensus, chmiAqi, openAqi, owmPollution, radarRain, fallenRain, mountains, writtenForecast, river, spaceWeather, slovakBorder] = await Promise.all([
    weatherPromise,
    isCzech ? optional(runLegacyJson(warningsHandler, query) as Promise<any>, 'Warnings') : null,
    buildServerConsensus(location, {
      patient,
      waitedMs,
      onEarlyConsensus: onCore
        ? (result) => {
            earlyConsensus = result
            tryEmitCore()
          }
        : undefined,
    }),
    isCzech ? optional(chmiAirQuality(query), 'ČHMÚ AQI') : null,
    optional(camsAirQuality(location), 'CAMS AQI'),
    optional(openWeatherMapPollution(location, query), 'OWM pollution'),
    // Without it the page reads rain from the hourly forecast, so a radar outage does not make the bundle partial.
    radarRainAhead(lat, lon),
    isCzech ? fallenRainAt(lat, lon) : null,
    isCzech ? mountainFiles() : null,
    // An addition to the forecast, so a bundle without it still counts as complete.
    writtenForecastAt(lat, lon, patient ? UPSTREAM_TIMEOUT_MS : OPTIONAL_BUDGET_MS),
    // It adds one line on a few days a year, so neither its delay nor its failure counts as a missing source.
    isCzech ? withTimeout(floodForecastNearby(lat, lon), OPTIONAL_BUDGET_MS, 'Rivers').catch(() => null) : null,
    // Global bonus feed (only rendered at Kp >= 4), so never slows down or invalidates the bundle.
    withTimeout(currentSpaceWeather(), OPTIONAL_BUDGET_MS, 'SWPC').catch(() => null),
    slovakBorderAt(lat, lon),
  ])

  // One missing Open-Meteo answer must not blank the page while other models have a forecast.
  if (!weather && !Number.isFinite(consensus.consensus?.temperature)) throw new Error('Weather unavailable')
  // Only that answer knows the time zone, and without it the hours abroad would be labelled with Prague time.
  if (!weather && !usesPragueTime(lat, lon)) throw new Error('Time zone unavailable')
  rememberElevation(location, weather?.elevation)

  return {
    weather,
    warnings: warnings?.warnings || [],
    warningsAttribution: warnings?.attribution || null,
    warningsMissing: isCzech && !warnings,
    slovakBorder,
    aqi: aggregateAqi(chmiAqi, openAqi, owmPollution),
    consensus,
    radarRain,
    fallenRain,
    mountains: mountainReport(mountains, { lat, lon, elevation: weather?.elevation }, consensus.consensus),
    writtenForecast,
    normalMaxima: normalMaximaAt(lat, lon, weather?.elevation),
    yesterday: await yesterdayNear({ lat, lon, elevation: numberOrNull(weather?.elevation) }),
    river,
    spaceWeather,
    partial: sideSourceLate || consensus.partial,
    sideSourceFailed,
    stationsMissing: consensus.stationsMissing,
    requestLat: lat,
    requestLon: lon,
    updatedAt: new Date(dataTime(startedAt, consensus, weather)).toISOString(),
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

function hasPragueClock({ hourly, utc_offset_seconds: offset }) {
  const first = hourly?.time?.[0]
  return !first || parsePragueTime(first).getTime() === Date.parse(`${first}Z`) - offset * 1000
}

/** Pages opened before the bundle carried the zone of the place ask without `view` and read every hour as Prague time. */
async function pragueTimeView(bundle, location) {
  if (!bundle.weather || hasPragueClock(bundle.weather)) return bundle
  const query = { lat: String(location.lat), lon: String(location.lon), timezone: 'Europe/Prague' }
  return { ...bundle, weather: await openMeteoBaseline(location, query) }
}

/** Pages opened before warnings were announced ahead ask without `view` and draw every warning as one in force. */
function withoutComingWarnings(bundle) {
  return { ...bundle, warnings: bundle.warnings.filter(({ onset }) => !(Date.parse(onset) > Date.now())) }
}

function showAs(view, bundle, location) {
  if (view === 'compact') return compactView(bundle)
  return view === 'full' ? bundle : pragueTimeView(withoutComingWarnings(bundle), location)
}

/** One build per place at a time, unless the running one started before the host went to sleep. */
function startOnce(running, key, build) {
  const known = running.get(key)
  if (known && ageOf(known.startedAt) < SHARE_UNFINISHED_MS) return known.promise

  const startedAt = Date.now()
  const promise = build()
    .then((payload) => {
      if (!payload.partial) rememberBundle(key, payload, startedAt)
      return payload
    })
    .finally(() => {
      if (running.get(key)?.promise === promise) running.delete(key)
    })
  running.set(key, { startedAt, promise })
  return promise
}

/** Stays until every source has answered or failed. */
function completeBundle(key, lat, lon) {
  return startOnce(completions, key, () => buildHomeBundle(lat, lon, { patient: true }))
}

/** Nobody waits for this one. The follow-up request finds the result. */
function completeInBackground(key, lat, lon) {
  completeBundle(key, lat, lon).catch(() => undefined)
}

/** The result of a background completion, for a request that comes late enough to be the follow-up. */
async function awaitedCompletion(key) {
  const completion = completions.get(key)
  const age = completion ? ageOf(completion.startedAt) : 0
  if (age < FOLLOW_UP_AFTER_MS || age >= SHARE_UNFINISHED_MS) return null
  const tooLate = new Promise((resolve) => setTimeout(resolve, UNANNOUNCED_WAIT_MS, null))
  const payload: any = await Promise.race([completion.promise.catch(() => null), tooLate])
  return payload?.partial ? null : payload
}

/** `mayWait` comes from a page that already shows an answer and asks for the sources missing in it. */
async function findBundle(key, lat, lon, mayWait) {
  const askedAt = Date.now()
  const cached = cache.get(key)
  const cacheAge = cached ? ageOf(cached.at) : Number.POSITIVE_INFINITY
  if (cached && cacheAge < freshFor(cached.payload)) {
    return { state: 'HIT', cacheControl: sharedCacheControl(cacheAge, cached.payload), payload: cached.payload }
  }

  const completed = await (mayWait ? completeBundle(key, lat, lon).catch(() => null) : awaitedCompletion(key))
  if (completed) {
    // Its time runs from the start of the build, which may have waited long for one source.
    const age = ageOf(cache.get(key)?.at ?? Date.now())
    return completed.partial
      ? { state: 'PARTIAL', cacheControl: 'no-store', payload: completed }
      : { state: 'MISS', cacheControl: sharedCacheControl(age, completed), payload: completed }
  }

  // The client asks again in a moment, so neither an older nor an incomplete copy may stay on a CDN.
  if (cached && cacheAge < usableFor(cached.payload)) {
    completeInBackground(key, lat, lon)
    return { state: 'STALE', cacheControl: 'no-store', payload: cached.payload }
  }
  const payload = await startOnce(inFlight, key, () => buildHomeBundle(lat, lon, { waitedMs: Date.now() - askedAt }))
  if (!payload.partial) return { state: 'MISS', cacheControl: sharedCacheControl(0, payload), payload }
  completeInBackground(key, lat, lon)
  return { state: 'PARTIAL', cacheControl: 'no-store', payload }
}

/** A new answer can be old as well, when it had to be built from what an outage left in memory. */
function holdsOldData(payload) {
  return ageOf(Date.parse(payload.updatedAt)) >= STALE_TTL_MS
}

function pause(ms: number) {
  return new Promise<null>((resolve) => setTimeout(resolve, ms, null))
}

/** In the shape of the compact view, from what the server knows about the whole country. Null when that is not enough. */
function quickBundle(lat, lon) {
  const startedAt = Date.now()
  // Elsewhere only Open-Meteo knows the clock of the place.
  const known = usesPragueTime(lat, lon) ? weatherAtHand({ lat, lon }, startedAt) : null
  if (!known) return null
  const { warnings, airQuality, consensus, stationsMissing, ...rest } = known
  return {
    ...compactHomeBundle({
      ...rest,
      consensus: { ...consensus, partial: true, stationsMissing },
      warnings: warnings?.warnings ?? [],
      warningsAttribution: warnings?.attribution ?? null,
      warningsMissing: inCzechia(lat, lon) && !warnings,
      slovakBorder: slovakBorderAtHand(lat, lon),
      aqi: airQuality && aggregateAqi(airQuality, null, null),
      yesterday: null,
      river: null,
      spaceWeather: spaceWeatherAtHand(),
      partial: true,
      sideSourceFailed: false,
      stationsMissing,
      requestLat: lat,
      requestLon: lon,
      updatedAt: new Date(dataTime(startedAt, consensus, known.weather)).toISOString(),
    }),
    quick: true,
  }
}

const NOTHING_AT_HAND = { quick: true, weather: null, consensus: null, forecast: null }

/** The complete bundle when somebody has asked for the place lately, or else what is in memory for every place. */
async function findQuickAnswer({ lat, lon }) {
  const cached = cache.get(cacheKey(lat, lon))
  const cacheAge = cached ? ageOf(cached.at) : Number.POSITIVE_INFINITY
  if (cached && cacheAge < usableFor(cached.payload)) {
    const freshSeconds = Math.floor((freshFor(cached.payload) - cacheAge) / 1000)
    const isStale = freshSeconds < 1 || holdsOldData(cached.payload)
    const body = { ...compactView(cached.payload), quick: false, ...(isStale && { stale: true }) }
    return { state: isStale ? 'STALE' : 'HIT', sharedSeconds: isStale ? 0 : Math.min(QUICK_SHARED_S, freshSeconds), body }
  }

  let bundle = quickBundle(lat, lon)
  if ((!bundle || bundle.stationsMissing) && usesPragueTime(lat, lon)) {
    // Built also when it comes too late for this answer: that starts the downloads of everything else.
    const arrived = weatherArrival({ lat, lon }).then(() => quickBundle(lat, lon))
    bundle = (await Promise.race([arrived, pause(QUICK_WAIT_MS)])) ?? quickBundle(lat, lon)
  }
  if (!bundle) return { state: 'EMPTY', sharedSeconds: 0, body: { ...NOTHING_AT_HAND, requestLat: lat, requestLon: lon } }
  const isStale = holdsOldData(bundle)
  return { state: 'QUICK', sharedSeconds: isStale ? 0 : QUICK_SHARED_S, body: isStale ? { ...bundle, stale: true } : bundle }
}

/** Rounded like in the address the page asks for next, so that both answers are about the same place. */
function pagePlace({ lat, lon }) {
  return { lat: Number(lat.toFixed(3)), lon: Number(lon.toFixed(3)) }
}

/** Without coordinates the visitor is located first, which saves a first visit one of its two requests in a row. */
async function answerQuickly(req, res) {
  const isLocated = req.query.lat === undefined && req.query.lon === undefined
  const asked = parseCoordinates(req.query)
  if (!isLocated && !asked) return res.status(400).json({ error: 'Chybí platné lat nebo lon.' })

  const found = isLocated ? await Promise.race([locateVisitor(req), pause(LOCATE_WAIT_MS)]) : null
  const place = found ? pagePlace(found) : asked
  const { state, sharedSeconds, body } = place ? await findQuickAnswer(place) : { state: 'EMPTY', sharedSeconds: 0, body: NOTHING_AT_HAND }
  const cacheControl = sharedSeconds ? `public, s-maxage=${sharedSeconds}` : 'no-store'
  res.setHeader('Cache-Control', isLocated ? 'private, no-store' : cacheControl)
  res.setHeader('X-Home-Cache', state)
  return res.status(200).json(found ? { ...body, place: found } : body)
}

/**
 * Progressive SSE builder for `/api/home/stream`:
 * 1) `quick` immediately from RAM (~1–15 ms)
 * 2) `core` the moment 8 forecast models + ČHMÚ arrive (~250–400 ms on cold cities)
 * 3) `full` once every source settles (cached for subsequent visitors)
 */
export async function streamHomeBundle(
  lat: number,
  lon: number,
  emit: (event: 'quick' | 'core' | 'full', data: any, cacheState: string) => void,
) {
  const key = cacheKey(lat, lon)
  const cached = cache.get(key)
  const cacheAge = cached ? ageOf(cached.at) : Number.POSITIVE_INFINITY
  if (cached && cacheAge < freshFor(cached.payload)) {
    emit('full', compactView(cached.payload), 'HIT')
    return
  }

  const quick = await findQuickAnswer({ lat, lon })
  if (quick.body?.consensus) emit('quick', quick.body, quick.state)

  if (cached && cacheAge < usableFor(cached.payload)) {
    completeInBackground(key, lat, lon)
    emit('full', { ...compactView(cached.payload), stale: true }, 'STALE')
    return
  }

  const payload = await startOnce(inFlight, key, () =>
    buildHomeBundle(lat, lon, {
      onCore: (core) => emit('core', core, 'CORE'),
    }),
  )
  const isStale = holdsOldData(payload)
  const body = compactView(payload)
  emit('full', isStale ? { ...body, stale: true } : body, payload.partial ? 'PARTIAL' : 'MISS')
  if (payload.partial) completeInBackground(key, lat, lon)
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.query.view === 'quick') return answerQuickly(req, res)

  const place = parseCoordinates(req.query)
  if (!place) return res.status(400).json({ error: 'Chybí platné lat nebo lon.' })
  const { lat, lon } = place

  if (req.query.view === 'details') {
    const { weatherDetails } = await import('./weatherDetails')
    res.setHeader('Cache-Control', 'private, no-store')
    return res.status(200).json(await weatherDetails(lat, lon))
  }

  try {
    const { state, cacheControl, payload } = await findBundle(cacheKey(lat, lon), lat, lon, req.query.wait === '1')
    const body = await showAs(req.query.view, payload, { lat, lon })
    const isStale = state === 'STALE' || holdsOldData(payload)
    res.setHeader('Cache-Control', isStale ? 'no-store' : cacheControl)
    res.setHeader('X-Home-Cache', state)
    return res.status(200).json(isStale ? { ...body, stale: true } : body)
  } catch (error) {
    // A bundle past its five minutes stays unused: the client keeps its own copy and labels it as offline data.
    return res.status(502).json({
      error: 'Home bundle failed.',
      detail: error instanceof Error ? error.message : String(error),
    })
  }
}
