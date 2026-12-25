import { daytimeHours, daytimeMaximum } from './dayOutlook'
import { formatTemperature } from './formatters'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import type { QuietLine } from './quietLines'
import { upcomingHours } from './rainOutlook'

/** Half of all days are closer to the normal than this, and the normal of a place may itself be off by 1 °C. */
const NOTABLE_DIFFERENCE = 3
/** Reached on 6 to 11 % of days in the last ten years, depending on the station. */
const EXCEPTIONAL_DIFFERENCE = 8
const MONTHS = ['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince']

function partOfMonth(day: number) {
  if (day <= 10) return 'začátkem'
  return day <= 20 ? 'v polovině' : 'koncem'
}

/**
 * The usual maximum of a day and its part of the year. Straight line between the middles of the months; against thirty
 * years of days in Ruzyně it is off by 0.9 °C at most.
 */
function usualOn(key: string, maxima: number[]) {
  const [year, month, day] = key.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const fromMiddle = (day - 0.5) / daysInMonth - 0.5
  const own = maxima[month - 1]
  const neighbour = maxima[(month - 1 + Math.sign(fromMiddle) + 12) % 12]
  return { maximum: own + Math.abs(fromMiddle) * (neighbour - own), season: `${partOfMonth(day)} ${MONTHS[month - 1]}` }
}

/**
 * Highest temperature while people are out, or null once its hour is over: what is left of the day has no normal. The
 * warm air a front leaves at midnight does not make a warm day.
 */
function maximumAhead(day: ForecastDay, now: number, timeZone: string) {
  const hours = daytimeHours(day, timeZone)
  const left = upcomingHours(hours, now, hours.length)
  const highest = (some: HourlyPoint[]) => Math.max(...some.map(({ temperature }) => temperature ?? -Infinity))
  return left.length && highest(left) === highest(hours) ? daytimeMaximum(day, timeZone) : null
}

type Place = { normalMaxima: number[] | null; now: number; timeZone: string }

/** "Nejvýš 7 °C, o 5 °C víc než obvykle koncem prosince." or null for a day like any other. */
export function againstNormal({ day, normalMaxima, now, timeZone }: Place & { day: ForecastDay }) {
  const highest = maximumAhead(day, now, timeZone)
  if (!normalMaxima || highest === null) return null
  const { maximum, season } = usualOn(day.key, normalMaxima)
  const difference = Math.round(highest) - maximum
  const degrees = Math.round(Math.abs(difference))
  if (degrees < NOTABLE_DIFFERENCE) return null
  // The row above shows the maximum of the whole day.
  const start = highest === day.tempMax ? 'Nejvýš' : 'Přes den nejvýš'
  return `${start} ${formatTemperature(highest)}, o ${degrees} °C ${difference > 0 ? 'víc' : 'méně'} než obvykle ${season}.`
}

/**
 * "Zítra až 14 °C, obvykle bývá 5 °C." for the few days people talk about, null for all others. Today counts until its
 * warmest hour is over, then tomorrow. Short enough for one line of a phone, so that the page does not move.
 */
export function exceptionalMaximum({ days: [today, tomorrow], normalMaxima, now, timeZone }: Place & {
  /** From today on. */
  days: ForecastDay[]
}): QuietLine | null {
  if (!normalMaxima || !today) return null
  const highestToday = maximumAhead(today, now, timeZone)
  const day = highestToday === null ? tomorrow : today
  const highest = highestToday ?? (tomorrow ? daytimeMaximum(tomorrow, timeZone) : null)
  if (highest === null) return null
  const { maximum } = usualOn(day.key, normalMaxima)
  const difference = Math.round(highest) - maximum
  if (Math.abs(difference) < EXCEPTIONAL_DIFFERENCE) return null
  const text = `${day === today ? 'Dnes' : 'Zítra'} ${difference > 0 ? 'až' : 'jen'} ${formatTemperature(highest)}, obvykle bývá ${formatTemperature(maximum)}.`
  return { kind: 'season', text }
}
