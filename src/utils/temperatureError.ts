import { parseOpenMeteoTime } from './weatherMath'
import type { ForecastDay } from './hourlyForecast'

const MS_PER_HOUR = 60 * 60 * 1000
const MS_PER_DAY = 24 * MS_PER_HOUR

/**
 * Models that reach past the second day, with their weights in the consensus. Ensemble means are left out: they are
 * other runs of the same models, so they agree without knowing more.
 */
const INDEPENDENT_MODELS = { icon_seamless: 3, ecmwf_ifs: 3, ecmwf_aifs: 3, arpege: 2, gfs: 2, gem: 1 }
const MIN_MODELS = 4

/**
 * How far off the maximum is in four cases out of five. Fitted on archived runs from December to May at eight stations
 * and checked from June to November at seven others: it held in 81, 81, 89 and 84 % of cases today, tomorrow, in three
 * and in five days, and in 80, 84 and 84 % for the days in between, which had no part in the fit. The minimum has no
 * such number, because there the models disagree about as much when they are right.
 */
const ERROR = { base: 0.4, perDay: 0.25, perSpread: 0.8 }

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
