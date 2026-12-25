import { parseOpenMeteoTime } from './weatherMath'
import type { ForecastDay } from './hourlyForecast'

const MS_PER_HOUR = 60 * 60 * 1000
const MS_PER_DAY = 24 * MS_PER_HOUR

/**
 * Models that reach past the second day, with their weights in the consensus. Ensemble means are left out: they are
 * other runs of the same models, so they agree without knowing more. A model the consensus does not use has no series
 * and no voice: the mix with GEM and the one with AICON in its place both hold with the numbers below.
 */
const INDEPENDENT_MODELS = { icon_seamless: 3, ecmwf_ifs: 3, ecmwf_aifs: 3, aicon: 3, arpege: 2, gfs: 2, gem: 1 }
const MIN_MODELS = 4

/**
 * How far off the maximum on the page is in four cases out of five. Checked at 14 stations over a year, with each
 * mix of models, against runs as fresh as an evening visitor sees them: it held in 80 to 86 % of cases on each of the
 * seven days and in 82 to 86 % in each season. A visitor in the morning sees older runs, and in November and December
 * it held in 78 % there. It is too narrow in Plzeň (72 %) and on Lysá hora (67 to 70 %).
 * The spread of the ensembles would make it only 3 % better. The minimum has no such number: neither disagreement nor
 * spread says on which day it will be wrong.
 */
const ERROR = { base: 0.5, perDay: 0.25, perSpread: 0.8 }

/** Weighted standard deviation of what the models say. */
function spread(values: Array<{ value: number; weight: number }>) {
  const weights = values.reduce((sum, { weight }) => sum + weight, 0)
  const mean = values.reduce((sum, { value, weight }) => sum + value * weight, 0) / weights
  return Math.sqrt(values.reduce((sum, { value, weight }) => sum + (value - mean) ** 2 * weight, 0) / weights)
}

/** Highest temperature of each day by one model. A day with an hour missing is left out: it may be the warmest one. */
function dailyMaxima({ time = [], temperature_2m: temperatures = [], utc_offset_seconds: offset }: any, dayOfHour: Map<number, ForecastDay>) {
  const days = new Map<ForecastDay, number[]>()
  time.forEach((stamp, index) => {
    const day = dayOfHour.get(Math.floor(parseOpenMeteoTime(stamp, offset).getTime() / MS_PER_HOUR))
    const temperature = temperatures[index]
    if (!day || temperature == null) return
    days.set(day, [...(days.get(day) ?? []), temperature])
  })
  return new Map([...days].filter(([day, hours]) => hours.length === day.hours.length).map(([day, hours]) => [day, Math.max(...hours)]))
}

/** Adds to each day how far its maximum may be off, in °C. Null where too few models reach. */
export function withTemperatureErrors(days: ForecastDay[], forecastSeries: any[] | undefined, today: string): ForecastDay[] {
  const dayOfHour = new Map(days.flatMap((day) => day.hours.map((hour) => [Math.floor(hour.time.getTime() / MS_PER_HOUR), day] as const)))
  const models = (forecastSeries ?? [])
    .filter((series) => series.id in INDEPENDENT_MODELS && series.kind === 'openmeteo' && series.data)
    .map((series) => ({ weight: INDEPENDENT_MODELS[series.id], maxima: dailyMaxima(series.data, dayOfHour) }))

  return days.map((day) => {
    const values = models.flatMap(({ weight, maxima }) => (maxima.has(day) ? [{ value: maxima.get(day)!, weight }] : []))
    const daysAhead = Math.round((Date.parse(day.key) - Date.parse(today)) / MS_PER_DAY)
    if (values.length < MIN_MODELS || daysAhead < 0) return { ...day, tempMaxError: null }
    return { ...day, tempMaxError: ERROR.base + ERROR.perDay * daysAhead + ERROR.perSpread * spread(values) }
  })
}
