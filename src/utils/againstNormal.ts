import { dayOutlook, type DayOutlook } from './dayOutlook'
import { formatTemperature } from './formatters'
import type { ForecastDay } from './hourlyForecast'
import type { QuietLine } from './quietLines'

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

/** "Nejvýš 7 °C, o 5 °C víc než obvykle koncem prosince." or null for a day like any other. */
export function againstNormal(day: ForecastDay, { tempMax }: Pick<DayOutlook, 'tempMax'>, normalMaxima: number[] | null) {
  // Once the warmest hour is over, the page shows the maximum of the evening, which has no normal.
  if (!normalMaxima || day.tempMax === null || tempMax !== day.tempMax) return null
  const { maximum, season } = usualOn(day.key, normalMaxima)
  const difference = Math.round(tempMax) - maximum
  const degrees = Math.round(Math.abs(difference))
  if (degrees < NOTABLE_DIFFERENCE) return null
  return `Nejvýš ${formatTemperature(tempMax)}, o ${degrees} °C ${difference > 0 ? 'víc' : 'méně'} než obvykle ${season}.`
}

/**
 * "Zítra až 14 °C, obvykle bývá 5 °C." for the few days people talk about, null for all others. Today counts until its
 * warmest hour is over, then tomorrow. Short enough for one line of a phone, so that the page does not move.
 */
export function exceptionalMaximum({ days: [today, tomorrow], normalMaxima, now, timeZone }: {
  /** From today on. */
  days: ForecastDay[]
  normalMaxima: number[] | null
  now: number
  timeZone: string
}): QuietLine | null {
  if (!normalMaxima || !today) return null
  const isAhead = dayOutlook(today, now, timeZone).tempMax === today.tempMax
  const day = isAhead ? today : tomorrow
  if (day?.tempMax == null) return null
  const { maximum } = usualOn(day.key, normalMaxima)
  const difference = Math.round(day.tempMax) - maximum
  if (Math.abs(difference) < EXCEPTIONAL_DIFFERENCE) return null
  const text = `${isAhead ? 'Dnes' : 'Zítra'} ${difference > 0 ? 'až' : 'jen'} ${formatTemperature(day.tempMax)}, obvykle bývá ${formatTemperature(maximum)}.`
  return { kind: 'season', text }
}
