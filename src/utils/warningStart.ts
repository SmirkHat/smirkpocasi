import { formatClock } from './formatters'
import { DEFAULT_TIME_ZONE, dayKey } from './hourlyForecast'

const DAY_MS = 24 * 60 * 60 * 1000
const FROM_WEEKDAY = ['neděle', 'pondělí', 'úterý', 'středy', 'čtvrtka', 'pátku', 'soboty']

/**
 * "od zítřka 3:00" or "od soboty 3:00" for a warning that is not in force yet, null once it is. ČHMÚ warns Czech
 * districts, so in Prague time.
 */
export function warningStart(onset: string | null | undefined, now: number) {
  const start = Date.parse(onset ?? '')
  if (!(start > now)) return null
  const day = (time: number) => Date.parse(dayKey(new Date(time), DEFAULT_TIME_ZONE))
  const daysAhead = (day(start) - day(now)) / DAY_MS
  const from = daysAhead === 0 ? '' : `${daysAhead === 1 ? 'zítřka' : FROM_WEEKDAY[new Date(day(start)).getUTCDay()]} `
  return `od ${from}${formatClock(new Date(start), DEFAULT_TIME_ZONE)}`
}
