import { normalizeAccuweather } from '../api/normalizers/accuweather'
import { normalizeAladin } from '../api/normalizers/aladin'
import { normalizeAviation } from '../api/normalizers/aviation'
import { normalizeBmkg } from '../api/normalizers/bmkg'
import { normalizeCHMI } from '../api/normalizers/chmi'
import { normalizeFmi } from '../api/normalizers/fmi'
import { normalizeInpocasiStation } from '../api/normalizers/inpocasi'
import { normalizeMeteoam } from '../api/normalizers/meteoam'
import { normalizeMeteocentrum } from '../api/normalizers/meteocentrum'
import { normalizeMeteosource } from '../api/normalizers/meteosource'
import { normalizeNeighborStation } from '../api/normalizers/neighborStation'
import { normalizeNws } from '../api/normalizers/nws'
import { normalizeOpenMeteo } from '../api/normalizers/openmeteo'
import { normalizeOpenWeatherMap } from '../api/normalizers/openweathermap'
import { normalizePirateWeather } from '../api/normalizers/pirateweather'
import { normalizePocasiCz } from '../api/normalizers/pocasicz'
import { normalizeSmhi } from '../api/normalizers/smhi'
import { normalizeTomorrowio } from '../api/normalizers/tomorrowio'
import { normalizeWeatherApi } from '../api/normalizers/weatherapi'
import { normalizeWeatherbit } from '../api/normalizers/weatherbit'
import { normalizeWeatherCom } from '../api/normalizers/weathercom'
import { normalizeWttr } from '../api/normalizers/wttr'
import { normalizeXweather } from '../api/normalizers/xweather'
import { normalizeYr } from '../api/normalizers/yr'
import { fetchBrightsky } from '../api/brightsky'
import { fetchOpenSenseMap } from '../api/opensensemap'
import { fetchSensorCommunity } from '../api/sensorcommunity'
import { PROVIDERS } from '../config/providers'
import { buildResult, locationInCoverage, OBSERVATION_SOURCE_IDS } from '../utils/consensusCore'
import { OPEN_METEO_TIMEOUT_MS, openMeteoSlot } from './openMeteoLimit'
import { numberOrNull } from '../utils/weatherMath'
import type { LegacyHandler } from './adaptVercelHandler'
import { runLegacyJson } from './runLegacyHandler'
import { radarRainNow } from './radarRain'
import { settleWithQuorum } from './settleWithQuorum'
import { expiresAfter, sharedRun, untilNextOpenMeteoStep } from './sharedRuns'

import handlerAccuweather from '../../handlers/accuweather'
import handlerAladin from '../../handlers/aladin'
import handlerAviation from '../../handlers/aviation'
import handlerBmkg from '../../handlers/bmkg'
import handlerChmi from '../../handlers/chmi'
import handlerFmi from '../../handlers/fmi'
import handlerGeosphere from '../../handlers/geosphere'
import handlerImgw from '../../handlers/imgw'
import handlerInpocasi from '../../handlers/inpocasi-stations'
import handlerMeteoam from '../../handlers/meteoam'
import handlerMeteocentrum from '../../handlers/meteocentrum'
import handlerMeteosource from '../../handlers/meteosource'
import handlerNetatmo from '../../handlers/netatmo'
import handlerNws from '../../handlers/nws'
import handlerOpenweathermap from '../../handlers/openweathermap'
import handlerPirateweather from '../../handlers/pirateweather'
import handlerPocasicz from '../../handlers/pocasicz'
import handlerShmu from '../../handlers/shmu'
import handlerSmhi from '../../handlers/smhi'
import handlerTomorrowio from '../../handlers/tomorrowio'
import handlerWeatherapi from '../../handlers/weatherapi'
import handlerWeatherbit from '../../handlers/weatherbit'
import handlerWeathercom from '../../handlers/weathercom'
import handlerWttr from '../../handlers/wttr'
import handlerWunderground from '../../handlers/wunderground'
import handlerXweather from '../../handlers/xweather'
import handlerYr from '../../handlers/yr'
import { REQUESTED_FORECAST_DAYS } from '../utils/forecastSeries'

const OPEN_METEO_HOST = 'https://api.open-meteo.com'
const ENSEMBLE_METEO_HOST = 'https://ensemble-api.open-meteo.com'
const PROVIDER_TIMEOUT_MS = 4500
const SECONDARY_TIMEOUT_MS = 3000
// A late source must not hold the page, but an answer that visibly changes with the follow-up is worse than a slow
// one. Replayed on 13 recorded places, the temperature on screen never changed when 5 % of the model weight was late.
const SOFT_DEADLINE_MS = 1100
const LATE_WEIGHT_SHARE = 0.05
// Personal stations get a little longer: in production an answer without Netatmo said 4 °C and the next one 5 °C.
const PERSONAL_STATION_DEADLINE_MS = 1600
// Any eight models are only good enough in an outage: with random ones it changed in 15-35 % of the replays.
const OUTAGE_DEADLINE_MS = 2500
// ČHMÚ readings carry most of the shown temperature, so the first answer waits for them longest. Later ones still
// count: the request behind them goes on for the follow-up of the page, which waits up to 20 s.
const CHMI_DEADLINE_MS = 3000
const CHMI_TIMEOUT_MS = 15_000
// By then every other source has answered or run out of its budget, so whatever is there goes out, however little it is.
const LONGEST_WAIT_MS = 5000
const FORECAST_QUORUM = 8
const NATIONAL_STATION_IDS = new Set(['chmi', 'shmu', 'geosphere', 'imgw', 'brightsky'])
// Late answers land here too, so the follow-up request is complete and instant.
const MODEL_CACHE_MS = 5 * 60 * 1000
const STATION_CACHE_MS = 3 * 60 * 1000

const CURRENT_FIELDS = [
  'temperature_2m',
  'apparent_temperature',
  'dew_point_2m',
  'precipitation',
  'precipitation_probability',
  'weather_code',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'relative_humidity_2m',
  'pressure_msl',
  'cloud_cover',
  'visibility',
  'uv_index',
].join(',')

// What the merged forecast reads. The rest of an hour matters only for models without a `current` block.
const FORECAST_FIELDS = [
  'temperature_2m',
  'precipitation',
  'precipitation_probability',
  'weather_code',
  'wind_speed_10m',
  'wind_direction_10m',
].join(',')

const ENSEMBLE_MEAN_FIELDS = [
  'temperature_2m',
  'temperature_2m_spread',
  'apparent_temperature',
  'dew_point_2m',
  'precipitation',
  'precipitation_probability',
  'weather_code',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'relative_humidity_2m',
  'pressure_msl',
  'cloud_cover',
  'visibility',
  'uv_index',
].join(',')

/** Fields that were empty for the whole range in an answer of each model on 25 December 2026. Asking for them costs the same. */
const NEVER_SENT: Record<string, string[]> = {
  ecmwf_ifs: ['visibility', 'uv_index'],
  ecmwf_aifs: ['wind_gusts_10m', 'visibility', 'uv_index'],
  ecmwf_aifs_eps_mean: ['precipitation_probability', 'wind_gusts_10m', 'visibility', 'uv_index'],
  // DWD stopped sending visibility on 30 November 2026.
  icon_seamless: ['visibility', 'uv_index'],
  icon_d2: ['visibility', 'uv_index'],
  aicon: ['apparent_temperature', 'precipitation_probability', 'weather_code', 'wind_gusts_10m', 'cloud_cover', 'visibility', 'uv_index'],
  icon_eu_eps_mean: ['apparent_temperature', 'dew_point_2m', 'relative_humidity_2m', 'precipitation_probability', 'visibility', 'uv_index'],
  arome: ['precipitation_probability', 'visibility', 'uv_index'],
  arpege: ['precipitation_probability', 'visibility', 'uv_index'],
  ecmwf_ifs_eps_mean: ['precipitation_probability', 'visibility', 'uv_index'],
  weathernext3: ['precipitation_probability', 'wind_gusts_10m', 'visibility', 'uv_index'],
  claef: ['precipitation_probability', 'visibility', 'uv_index'],
  icon_ch2_eps_mean: ['precipitation_probability', 'visibility', 'uv_index'],
  knmi_harmonie: ['precipitation_probability', 'pressure_msl', 'uv_index'],
  dmi_harmonie: ['precipitation_probability', 'uv_index'],
}

/** Every model computes the same sunrise. Three are enough for an answer when two of them fail. */
const SUN_TIMES_FROM = new Set(['ecmwf_ifs', 'icon_seamless', 'gfs'])

type Normalizer = (data: unknown) => unknown

const PROXY_PROVIDERS: Record<string, { handler: LegacyHandler; normalize: Normalizer; query?: Record<string, string> }> = {
  chmi: { handler: handlerChmi, normalize: normalizeCHMI },
  aviation: { handler: handlerAviation, normalize: normalizeAviation },
  shmu: { handler: handlerShmu, normalize: normalizeNeighborStation },
  geosphere: { handler: handlerGeosphere, normalize: normalizeNeighborStation },
  imgw: { handler: handlerImgw, normalize: normalizeNeighborStation },
  aladin: { handler: handlerAladin, normalize: normalizeAladin },
  yr: { handler: handlerYr, normalize: normalizeYr },
  smhi: { handler: handlerSmhi, normalize: normalizeSmhi },
  fmi: { handler: handlerFmi, normalize: normalizeFmi },
  nws: { handler: handlerNws, normalize: normalizeNws },
  meteoam: { handler: handlerMeteoam, normalize: normalizeMeteoam },
  bmkg: { handler: handlerBmkg, normalize: normalizeBmkg },
  weathercom: { handler: handlerWeathercom, normalize: normalizeWeatherCom },
  wttr: { handler: handlerWttr, normalize: normalizeWttr },
  pocasicz: { handler: handlerPocasicz, normalize: normalizePocasiCz },
  meteocentrum: { handler: handlerMeteocentrum, normalize: normalizeMeteocentrum },
  inpocasi: { handler: handlerInpocasi, normalize: normalizeInpocasiStation },
  weatherapi: { handler: handlerWeatherapi, normalize: normalizeWeatherApi },
  pirateweather: { handler: handlerPirateweather, normalize: normalizePirateWeather },
  // Air pollution is a separate paid call that the home bundle already makes for the air quality tile.
  openweathermap: { handler: handlerOpenweathermap, normalize: normalizeOpenWeatherMap, query: { parts: 'current,forecast' } },
  tomorrowio: { handler: handlerTomorrowio, normalize: normalizeTomorrowio },
  meteosource: { handler: handlerMeteosource, normalize: normalizeMeteosource },
  xweather: { handler: handlerXweather, normalize: normalizeXweather },
  weatherbit: { handler: handlerWeatherbit, normalize: normalizeWeatherbit },
  accuweather: { handler: handlerAccuweather, normalize: normalizeAccuweather },
  netatmo: { handler: handlerNetatmo, normalize: normalizeNeighborStation },
  wunderground: { handler: handlerWunderground, normalize: normalizeNeighborStation },
}

function timeoutMs(provider: { id?: string; weight?: number }) {
  if (provider.id === 'chmi') return CHMI_TIMEOUT_MS
  const weight = numberOrNull(provider?.weight)
  return weight !== null && weight >= 3 ? PROVIDER_TIMEOUT_MS : SECONDARY_TIMEOUT_MS
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout.`)), ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function requestOpenMeteoJson(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(OPEN_METEO_TIMEOUT_MS) })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data || data.error) {
    throw new Error(data?.reason || data?.error || 'Open-Meteo request failed.')
  }
  return { ...data, fetchedAt: new Date().toISOString() }
}

function fetchOpenMeteoJson(url: string) {
  return openMeteoSlot(() => requestOpenMeteoJson(url))
}

/** Open-Meteo counts every variable against the daily quota, so nothing is asked for that nobody reads. */
export function openMeteoFields(provider: { id: string; endpoint?: string }): { current?: string; hourly: string; daily?: string } {
  const sent = (fields: string) => fields.split(',').filter((field) => !NEVER_SENT[provider.id]?.includes(field)).join(',')
  const daily = SUN_TIMES_FROM.has(provider.id) ? { daily: 'sunrise,sunset' } : {}
  if (!provider.endpoint) return { hourly: sent(ENSEMBLE_MEAN_FIELDS), ...daily }
  // The ECMWF endpoint never sends `current`; its "now" is interpolated from the hours, which need every field.
  if (provider.endpoint === '/v1/ecmwf') return { hourly: sent(CURRENT_FIELDS), ...daily }
  return { current: sent(CURRENT_FIELDS), hourly: sent(FORECAST_FIELDS), ...daily }
}

type OpenMeteoProvider = { id: string; endpoint?: string; model?: string }

async function fetchOpenMeteoModelServer(location: { lat: number; lon: number }, provider: OpenMeteoProvider) {
  const params = new URLSearchParams({
    latitude: String(location.lat),
    longitude: String(location.lon),
    ...openMeteoFields(provider),
    timezone: 'Europe/Prague',
    forecast_days: String(REQUESTED_FORECAST_DAYS),
  })
  if (provider.model) params.set('models', provider.model)
  return fetchOpenMeteoJson(`${OPEN_METEO_HOST}${provider.endpoint}?${params}`)
}

async function fetchOpenMeteoEnsembleServer(location: { lat: number; lon: number }, provider: OpenMeteoProvider) {
  const params = new URLSearchParams({
    latitude: String(location.lat),
    longitude: String(location.lon),
    models: String(provider.model),
    ...openMeteoFields(provider),
    timezone: 'Europe/Prague',
    forecast_days: String(REQUESTED_FORECAST_DAYS),
  })
  return fetchOpenMeteoJson(`${ENSEMBLE_METEO_HOST}/v1/ensemble?${params}`)
}

const NO_COVERAGE = { providerStatus: 'not-applicable', error: 'Zdroj nemá pro tuto polohu pokrytí.' }

/** Regional model grids are rotated rather than lat/lon rectangles, so only Open-Meteo knows whether a point is inside. */
function noCoverageIfOutsideGrid(error: Error) {
  if (/no data is available for this location/i.test(error.message)) return NO_COVERAGE
  throw error
}

function isOpenMeteoModel(provider: (typeof PROVIDERS)[number]) {
  return Boolean(provider.endpoint) || String(provider.model ?? '').includes('ensemble')
}

/**
 * A source that needs a key this deployment does not carry can never answer. Leaving it out of the list
 * keeps it away from the second line of the nerd zone, where it would otherwise stand among the failures
 * on every visit, and saves the request that would end in 501 or 503.
 */
export function hasRequiredKey(provider: { requiredEnv?: string[] }) {
  return !provider.requiredEnv?.length || provider.requiredEnv.some((name) => Boolean(process.env[name]))
}

/** Cached raw and read again on every use: ensembles have no `current`, their "now" is a point between two hours. */
async function fetchOpenMeteoProvider(provider: (typeof PROVIDERS)[number], location: { lat: number; lon: number }) {
  const request = provider.endpoint ? fetchOpenMeteoModelServer : fetchOpenMeteoEnsembleServer
  const data = await sharedRun(
    provider.id,
    location,
    () => withTimeout(request(location, provider).catch(noCoverageIfOutsideGrid), timeoutMs(provider), provider.name),
    untilNextOpenMeteoStep,
  )
  return data === NO_COVERAGE ? data : { ...normalizeOpenMeteo(data), fetchedAt: data.fetchedAt }
}

async function fetchOneProvider(provider: (typeof PROVIDERS)[number], location: { lat: number; lon: number }) {
  if (!locationInCoverage(provider, location)) return NO_COVERAGE
  if (isOpenMeteoModel(provider)) return fetchOpenMeteoProvider(provider, location)

  const controller = provider.id === 'opensensemap' || provider.id === 'sensorcommunity' ? new AbortController() : null
  const run = async () => {
    const downloaded = (value: any) => value && { ...value, fetchedAt: value.fetchedAt ?? new Date().toISOString() }
    if (provider.id === 'brightsky') return downloaded(await fetchBrightsky(location))
    if (provider.id === 'opensensemap') return downloaded(await fetchOpenSenseMap(location, { signal: controller?.signal }))
    if (provider.id === 'sensorcommunity') return downloaded(await fetchSensorCommunity(location, { signal: controller?.signal }))

    const wired = PROXY_PROVIDERS[provider.id]
    if (!wired) throw new Error(`No server fetch for ${provider.id}`)
    const raw = await runLegacyJson(wired.handler, {
      lat: String(location.lat),
      lon: String(location.lon),
      ...wired.query,
    })
    if (raw && typeof raw === 'object' && 'providerStatus' in raw) return raw
    // Handlers that keep an answer to save a quota say when they got it.
    return downloaded({ ...(wired.normalize(raw) as object), fetchedAt: (raw as any)?.fetchedAt })
  }

  // The budget belongs to the shared run, not each request: a hung upstream fails once for everybody.
  const runWithBudget = async () => {
    try {
      return await withTimeout(run(), timeoutMs(provider), provider.name)
    } finally {
      controller?.abort()
    }
  }
  const isStation = OBSERVATION_SOURCE_IDS.has(provider.id)
  return sharedRun(provider.id, location, runWithBudget, expiresAfter(isStation ? STATION_CACHE_MS : MODEL_CACHE_MS))
}

function isForecastAnswer(provider: (typeof PROVIDERS)[number], result: any) {
  return (
    !OBSERVATION_SOURCE_IDS.has(provider.id) &&
    result?.status === 'fulfilled' &&
    numberOrNull(result.value?.temperature) !== null
  )
}

/** Waits for every provider, unlike the page: a benchmark has time, and a straggler is still a forecast. */
export async function fetchProviderValues(
  location: { lat: number; lon: number },
  include: (provider: (typeof PROVIDERS)[number]) => boolean,
) {
  const providers = PROVIDERS.filter((provider) => provider.enabled && hasRequiredKey(provider) && include(provider))
  const settled = await Promise.allSettled(providers.map((provider) => fetchOneProvider(provider, location)))
  return providers.map((provider, index) => ({ provider, result: settled[index] }))
}

/** True when only a small part of the model weight is late and every station network in `stationIds` has answered. */
export function hasEssentialSources(
  providers: { id: string; weight?: number }[],
  isSettled: (index: number) => boolean,
  stationIds: Set<string>,
) {
  let total = 0
  let late = 0
  for (const [index, provider] of providers.entries()) {
    const weight = numberOrNull(provider.weight) ?? 0
    total += weight
    if (isSettled(index)) continue
    if (stationIds.has(provider.id)) return false
    late += weight
  }
  return late <= total * LATE_WEIGHT_SHARE
}

/**
 * Fan-in all enabled providers in-process and build consensus.
 * `partial` tells the client that stragglers were left out and a follow-up request will include them.
 * `stationsMissing` says that ČHMÚ covers the place but is not in the answer, because it is late or has failed.
 * `patient` is for work nobody is waiting for: it stays until every provider answered or ran out of its budget.
 * `waitedMs` is how long the visitor has been waiting already.
 */
export async function buildServerConsensus(
  location: { lat: number; lon: number },
  {
    patient = false,
    waitedMs = 0,
    onEarlyConsensus,
  }: { patient?: boolean; waitedMs?: number; onEarlyConsensus?: (result: any) => void } = {},
) {
  const enabled = PROVIDERS.filter((provider) => provider.enabled && hasRequiredKey(provider))
  const settled: any[] = enabled.map(() => null)
  const radar = radarRainNow(location.lat, location.lon)
  const chmi = enabled.findIndex((provider) => provider.id === 'chmi')
  let earlySent = false
  const emitEarly = async () => {
    if (!onEarlyConsensus || earlySent) return
    const hasQuorumNow = enabled.filter((provider, index) => isForecastAnswer(provider, settled[index])).length >= FORECAST_QUORUM
    const chmiReady = !locationInCoverage(enabled[chmi], location) || settled[chmi] !== null
    if (!hasQuorumNow || !chmiReady) return
    earlySent = true
    const radarNow = await Promise.race([radar.catch(() => null), new Promise<null>((r) => setTimeout(r, 80, null))])
    onEarlyConsensus({
      ...buildResult(settled, Date.now(), radarNow, enabled),
      partial: true,
      stationsMissing: locationInCoverage(enabled[chmi], location) && settled[chmi]?.status !== 'fulfilled',
    })
  }
  const tasks = enabled.map(async (provider, index) => {
    try {
      settled[index] = { status: 'fulfilled', value: await fetchOneProvider(provider, location) }
    } catch (reason) {
      settled[index] = { status: 'rejected', reason }
    }
    if (onEarlyConsensus && !earlySent) void emitEarly()
  })

  const inRange = enabled.map((provider) => (locationInCoverage(provider, location) ? provider : { id: provider.id, weight: 0 }))
  const hasQuorum = () =>
    enabled.filter((provider, index) => isForecastAnswer(provider, settled[index])).length >= FORECAST_QUORUM
  const answeredWith = (stationIds: Set<string>) => () =>
    hasQuorum() && hasEssentialSources(inRange, (index) => settled[index] !== null, stationIds)
  // Five ČHMÚ thermometers arriving after the first answer moved the temperature by more than 1 °C in one case out of
  // ten. So even in an outage elsewhere the answer waits for them as long as a visitor can be asked to.
  const stages = [
    { afterMs: SOFT_DEADLINE_MS, ready: answeredWith(OBSERVATION_SOURCE_IDS) },
    { afterMs: PERSONAL_STATION_DEADLINE_MS, ready: answeredWith(NATIONAL_STATION_IDS) },
    { afterMs: OUTAGE_DEADLINE_MS, ready: () => hasQuorum() && settled[chmi] !== null },
    { afterMs: CHMI_DEADLINE_MS, ready: hasQuorum },
    { afterMs: Math.max(0, LONGEST_WAIT_MS - waitedMs), ready: () => true },
  ]
  await settleWithQuorum(tasks, patient ? [] : stages)
  earlySent = true
  return {
    ...buildResult(settled, Date.now(), await radar, enabled),
    partial: settled.includes(null),
    stationsMissing: locationInCoverage(enabled[chmi], location) && settled[chmi]?.status !== 'fulfilled',
  }
}
