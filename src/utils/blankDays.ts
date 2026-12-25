import { FORECAST_DAYS } from './forecastSeries'
import { dayKey, type ForecastDay, type HourlyPoint } from './hourlyForecast'

const HOUR_MS = 60 * 60 * 1000
const DAY_HOURS = 24

const unknown = {
  temperature: null,
  precipMm: null,
  precipProb: null,
  windSpeed: null,
  windDirection: null,
  weatherCode: null,
}

/**
 * The coming hours and days without a single number. Their names need no data, so the page can stand complete from the
 * first moment and the numbers only fill in.
 */
export function blankDays(now: number, timeZone: string): ForecastDay[] {
  const thisHour = Math.floor(now / HOUR_MS) * HOUR_MS
  const today = dayKey(new Date(now), timeZone)
  const days = new Map<string, HourlyPoint[]>()
  for (let offset = 1 - DAY_HOURS; offset < FORECAST_DAYS * DAY_HOURS; offset += 1) {
    const time = new Date(thisHour + offset * HOUR_MS)
    const key = dayKey(time, timeZone)
    if (key < today) continue
    const hour = { ...unknown, key: time.toISOString(), dayKey: key, time, sources: [], calculations: noCalculations }
    days.set(key, [...(days.get(key) ?? []), hour])
  }
  return [...days]
    .slice(0, FORECAST_DAYS)
    .map(([key, hours]) => ({ key, date: hours[0].time, tempMin: null, tempMax: null, precipSum: null, weatherCode: null, hours }))
}

function noCalculations(): never {
  throw new Error('An hour without data has no calculation.')
}
