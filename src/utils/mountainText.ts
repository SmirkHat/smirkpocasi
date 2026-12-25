import { formatClock } from './formatters'
import { DEFAULT_TIME_ZONE, dayKey } from './hourlyForecast'

/** A ČHMÚ station at a place people go to; `where` follows "leží" or "svítí", as in "na Churáňově". */
export type MountainStation = { name: string; where: string; elevation: number; distanceKm: number }

/** A hint about Krkonoše or Jeseníky ends with the avalanche bulletin behind it. Null for mountains without one. */
export type SafeHint = { safeUntil: string | null }

const DAY_MS = 24 * 60 * 60 * 1000
const DATE = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', timeZone: DEFAULT_TIME_ZONE })

export const CHMI_CREDIT = 'ČHMÚ (CC BY 4.0)'

export function endOf(time: number) {
  return Number.isFinite(time) ? new Date(time).toISOString() : null
}

export function isStillSafe({ safeUntil }: SafeHint, now: number) {
  return safeUntil === null || Date.parse(safeUntil) > now
}

/** "24. 12. v 7:00" */
export function stamp(time: string) {
  return `${DATE.format(new Date(time))} v ${formatClock(time, DEFAULT_TIME_ZONE)}`
}

/** "dnes v 7:00", "včera v 7:00" or the date. */
export function when(time: string, now: number) {
  const day = dayKey(new Date(time), DEFAULT_TIME_ZONE)
  const clock = formatClock(time, DEFAULT_TIME_ZONE)
  if (day === dayKey(new Date(now), DEFAULT_TIME_ZONE)) return `dnes v ${clock}`
  if (day === dayKey(new Date(now - DAY_MS), DEFAULT_TIME_ZONE)) return `včera v ${clock}`
  return stamp(time)
}
