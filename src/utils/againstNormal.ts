import type { DayOutlook } from './dayOutlook'
import { formatTemperature } from './formatters'
import type { ForecastDay } from './hourlyForecast'

/** Half of all days are closer to the normal than this, and the normal of a place may itself be off by 1 °C. */
const NOTABLE_DIFFERENCE = 3
const MONTHS = ['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince']

function partOfMonth(day: number) {
  if (day <= 10) return 'začátkem'
  return day <= 20 ? 'v polovině' : 'koncem'
}

/** Straight line between the middles of the months. Against thirty years of days in Ruzyně it is off by 0.9 °C at most. */
function normalOn(maxima: number[], year: number, month: number, day: number) {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const fromMiddle = (day - 0.5) / daysInMonth - 0.5
  const own = maxima[month - 1]
  const neighbour = maxima[(month - 1 + Math.sign(fromMiddle) + 12) % 12]
  return own + Math.abs(fromMiddle) * (neighbour - own)
}

/** "Nejvýš 7 °C, o 5 °C víc než obvykle koncem prosince." or null for a day like any other. */
export function againstNormal(day: ForecastDay, { tempMax }: Pick<DayOutlook, 'tempMax'>, normalMaxima: number[] | null) {
  // Once the warmest hour is over, the page shows the maximum of the evening, which has no normal.
  if (!normalMaxima || day.tempMax === null || tempMax !== day.tempMax) return null
  const [year, month, date] = day.key.split('-').map(Number)
  const difference = Math.round(tempMax) - normalOn(normalMaxima, year, month, date)
  const degrees = Math.round(Math.abs(difference))
  if (degrees < NOTABLE_DIFFERENCE) return null
  return `Nejvýš ${formatTemperature(tempMax)}, o ${degrees} °C ${difference > 0 ? 'víc' : 'méně'} než obvykle ${partOfMonth(date)} ${MONTHS[month - 1]}.`
}
