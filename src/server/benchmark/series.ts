import { OBSERVATION_SOURCE_IDS } from '../../utils/consensusCore'
import { extractForecastSeries } from '../../utils/forecastSeries'
import { buildMergedForecastDays, pragueHourKey } from '../../utils/hourlyForecast'
import { parsePragueTime } from '../../utils/weatherMath'
import { isCandidateSource } from './candidates'
import { RAIN_WINDOW_HOURS } from './config'

const SECONDS_PER_HOUR = 3600
const EVERY_HOUR_UP_TO_LEAD = 24
const SPARSE_STEP_HOURS = 3

export type HourValues = { temperature: number | null; wind: number | null; rain: number | null }
export type ForecastRow = HourValues & { valid: number }

type ForecastSeriesInput = { id: string; name?: string; weight: number; kind: string; data: unknown }

/**
 * A merged hour starts at its time, while observations and every stored forecast file rain under the end of its hour.
 * A source on its own keeps the hour its provider stamped, as since the first snapshot, so that its scores stay
 * comparable: the merge has moved its rain by `rainLagHours`, and this takes it back. Two sources are the exception,
 * because their first snapshots were misread: see `MISREAD_FIELDS`. A consensus always follows the merge, even when
 * only one source answered, and since December 2026 it is calculated by another method than before.
 */
function hoursToRainStamp(series: ForecastSeriesInput[], isConsensus: boolean) {
  const [ownSource] = isConsensus ? [] : series
  return ownSource ? ((ownSource.data as { rainLagHours?: number })?.rainLagHours ?? 0) : 1
}

/** Runs the series through the page's own merge, so the benchmark scores exactly what a visitor would have seen. */
export function hourlyValues({
  series,
  hourly,
  utcOffsetSeconds,
  isConsensus = false,
  probabilities,
}: {
  series: ForecastSeriesInput[]
  hourly?: unknown
  utcOffsetSeconds?: number
  isConsensus?: boolean
  probabilities?: Map<number, number>
}) {
  const { days } = buildMergedForecastDays({ hourly, utcOffsetSeconds, forecastSeries: series })
  const hours = days
    .flatMap((day) => day.hours)
    .map((hour) => ({ ...hour, epoch: Math.floor(hour.time.getTime() / 1000 / SECONDS_PER_HOUR) * SECONDS_PER_HOUR }))
  const stampShift = hoursToRainStamp(series, isConsensus) * SECONDS_PER_HOUR
  if (probabilities) {
    for (const { epoch, precipProb } of hours) {
      if (precipProb !== null && precipProb >= 0 && precipProb <= 100) probabilities.set(epoch + SECONDS_PER_HOUR, precipProb)
    }
  }
  const rainAt = new Map(hours.map((hour) => [hour.epoch + stampShift, hour.precipMm]))

  const values = new Map<number, HourValues>()
  for (const { epoch, temperature, windSpeed } of hours) {
    const rain = rainAt.get(epoch) ?? null
    // A model past the end of its range still has hours, with nothing in them. They are not part of its reach.
    if (temperature === null && windSpeed === null && rain === null) continue
    values.set(epoch, { temperature, wind: windSpeed, rain })
  }
  return values
}

/** Null unless every hour of the window is known, so a coarse source is not credited with a dry gap. */
export function rainWindowTotal(rainAt: (hour: number) => number | null | undefined, windowEnd: number) {
  let total = 0
  for (let step = 0; step < RAIN_WINDOW_HOURS; step += 1) {
    const rain = rainAt(windowEnd - step * SECONDS_PER_HOUR)
    if (rain === null || rain === undefined) return null
    total += rain
  }
  return total
}

// Every hour would mean 168 rows per source and station, about 5 MB a day. Long leads change slowly,
// and Prague hours keep the 3-hourly sources in, whose steps sit on local multiples of three.
function worthKeeping(valid: number, leadHours: number) {
  if (leadHours <= EVERY_HOUR_UP_TO_LEAD) return true
  const pragueHour = Number(pragueHourKey(new Date(valid * 1000)).slice(11))
  return pragueHour % SPARSE_STEP_HOURS === 0
}

/** Forecast rows from the moment of issue on. A rain window must lie wholly after issue, or part of it was already known. */
export function forecastRows(values: Map<number, HourValues>, issued: number, source?: string) {
  const rows: ForecastRow[] = []
  for (const [valid, hour] of values) {
    const leadHours = (valid - issued) / SECONDS_PER_HOUR
    // Météo-France is already sparse at 00, 03, … UTC. Sampling it on Prague multiples of three loses every lead.
    if (leadHours < 0 || (source !== 'meteofrance_point' && !worthKeeping(valid, leadHours))) continue
    rows.push({
      valid,
      temperature: hour.temperature,
      wind: hour.wind,
      rain:
        leadHours >= RAIN_WINDOW_HOURS ? rainWindowTotal((at) => values.get(at)?.rain, valid) : null,
    })
  }
  return rows
}

function stepSeries(provider: { id: string; name: string; weight: number }, steps: unknown[]) {
  return steps.length ? { id: provider.id, name: provider.name, weight: provider.weight, kind: 'steps', data: { steps } } : null
}

function numberTimesOrNull(value: unknown, factor: number) {
  return value === null || value === undefined ? null : Number(value) * factor
}

/**
 * Sources whose hours the page ignores: they have no series for the merged forecast, but they
 * do have a forecast to verify. Kept here so that measuring them does not change what visitors see.
 */
function benchmarkOnlySeries(provider: { id: string; name: string; weight: number }, raw: any) {
  if (isCandidateSource(provider.id) && Array.isArray(raw?.steps)) return stepSeries(provider, raw.steps)
  if (provider.id === 'pocasicz' && Array.isArray(raw?.entries)) {
    return stepSeries(
      provider,
      raw.entries.map((entry: any) => ({
        time: parsePragueTime(`${entry.localDate}T${entry.localTime}`).toISOString(),
        temperature: entry.temp ?? null,
        windSpeed: numberTimesOrNull(entry.wind, 3.6),
        precipitation: entry.precip ?? null,
      })),
    )
  }
  if (provider.id === 'weatherapi' && Array.isArray(raw?.forecast?.forecastday)) {
    return stepSeries(
      provider,
      raw.forecast.forecastday
        .flatMap((day: any) => day?.hour ?? [])
        .map((hour: any) => ({
          time: new Date(hour.time_epoch * 1000).toISOString(),
          temperature: hour.temp_c ?? null,
          windSpeed: hour.wind_kph ?? null,
          precipitation: hour.precip_mm ?? null,
        })),
    )
  }
  if (provider.id === 'pirateweather' && Array.isArray(raw?.hourly?.data)) {
    return stepSeries(
      provider,
      raw.hourly.data.map((hour: any) => ({
        time: new Date(hour.time * 1000).toISOString(),
        temperature: hour.temperature ?? null,
        windSpeed: numberTimesOrNull(hour.windSpeed, 3.6),
        precipitation: hour.precipIntensity ?? null,
      })),
    )
  }
  return null
}

/** `inConsensus` follows the page: a source it does not merge must not move the consensus being measured. */
export function seriesToVerify(provider: { id: string; name: string; weight: number }, value: { raw?: unknown }) {
  const merged = extractForecastSeries(provider, value, OBSERVATION_SOURCE_IDS) as ForecastSeriesInput | null
  if (merged) return { series: merged, inConsensus: true }
  const own = benchmarkOnlySeries(provider, value.raw)
  return own ? { series: own as ForecastSeriesInput, inConsensus: false } : null
}
