import { hourOfDay } from './formatters'
import { DAILY_EXTREME_MARGIN, type ForecastDay } from './hourlyForecast'

/**
 * From here on it is worth dressing differently. Over a year at 15 stations the announced side was right in 99.8 % of
 * cases and the difference was at least 2 °C in 98 %. The sentence comes on about one day in six.
 */
const NOTABLE_CHANGE = 5
/** By then the warmest hours are mostly over, and the question is what tomorrow brings. */
const HOUR_TO_LOOK_AHEAD = 14
const DAY_MS = 24 * 60 * 60 * 1000

/** Extremes of full hours. The real ones lie between them, as in the days of the forecast. */
export type PastDay = { date: string; tempMin: number; tempMax: number }

/** Null for an answer from before midnight: what it calls yesterday is two days ago. */
function maximumBefore(today: ForecastDay | undefined, day: PastDay | null | undefined) {
  if (!today || !day || Date.parse(today.key) - Date.parse(day.date) !== DAY_MS) return null
  return day.tempMax + (day.tempMax - day.tempMin) * DAILY_EXTREME_MARGIN
}

/** "Zítra bude přes den o 7° chladněji než dnes.", or null when the days are alike. */
export function temperatureChange({ days: [today, tomorrow], yesterday, now, timeZone }: {
  /** From today on. */
  days: ForecastDay[]
  yesterday?: PastDay | null
  now: number
  timeZone: string
}) {
  const isEarly = hourOfDay(new Date(now), timeZone) < HOUR_TO_LOOK_AHEAD
  const from = isEarly ? maximumBefore(today, yesterday) : today?.tempMax
  const to = isEarly ? today?.tempMax : tomorrow?.tempMax
  if (from == null || to == null) return null

  // The list below shows whole degrees, so the difference has to be the one a visitor can work out from them.
  const change = Math.round(to) - Math.round(from)
  if (Math.abs(change) < NOTABLE_CHANGE) return null
  const [day, comparedTo] = isEarly ? ['Dnes', 'včera'] : ['Zítra', 'dnes']
  return `${day} bude přes den o ${Math.abs(change)}° ${change < 0 ? 'chladněji' : 'tepleji'} než ${comparedTo}.`
}
