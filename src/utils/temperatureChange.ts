import { daytimeMaximum } from './dayOutlook'
import { hourOfDay } from './formatters'
import { DAILY_EXTREME_MARGIN, type ForecastDay } from './hourlyForecast'

/**
 * From here on it is worth dressing differently. Over a year at 15 stations the announced side was right in 99.8 % of
 * cases and the difference was at least 2 °C in 99 %, both for the maximum from 8:00 to 20:00. The sentence comes on
 * about one day in six.
 */
const NOTABLE_CHANGE = 5
/** By then the warmest hours are mostly over, and the question is what tomorrow brings. */
const HOUR_TO_LOOK_AHEAD = 14
const DAY_MS = 24 * 60 * 60 * 1000

/** Extremes of full hours. The real ones lie between them, as in the days of the forecast. */
export type PastDay = { date: string; tempMin: number; tempMax: number; /** From 8:00 to 20:00. */ daytimeMax?: number }

/** Null for an answer from before midnight: what it calls yesterday is two days ago. */
function maximumBefore(today: ForecastDay | undefined, day: PastDay | null | undefined) {
  if (!today || !day || Date.parse(today.key) - Date.parse(day.date) !== DAY_MS) return null
  // An answer saved by the version before knows only the extremes of the whole day.
  if (day.daytimeMax == null) return null
  const isWarmestByDay = day.daytimeMax === day.tempMax
  return isWarmestByDay ? day.tempMax + (day.tempMax - day.tempMin) * DAILY_EXTREME_MARGIN : day.daytimeMax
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
  const maximumOf = (day: ForecastDay | undefined) => (day ? daytimeMaximum(day, timeZone) : null)
  const from = isEarly ? maximumBefore(today, yesterday) : maximumOf(today)
  const to = maximumOf(isEarly ? today : tomorrow)
  if (from === null || to === null) return null

  // The list below shows whole degrees, so the difference has to be the one a visitor can work out from them, unless
  // the warmest hour is one of the night.
  const change = Math.round(to) - Math.round(from)
  if (Math.abs(change) < NOTABLE_CHANGE) return null
  const [day, comparedTo] = isEarly ? ['Dnes', 'včera'] : ['Zítra', 'dnes']
  return `${day} bude přes den o ${Math.abs(change)}° ${change < 0 ? 'chladněji' : 'tepleji'} než ${comparedTo}.`
}
