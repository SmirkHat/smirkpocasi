import { formatClock, formatRainAmount } from './formatters'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'

const HOUR_MS = 60 * 60 * 1000
/** The server sends nothing older than four hours. */
const MAX_AGE_MS = 5 * HOUR_MS

/**
 * Rain that fell at a place in each of the last 24 hours, the oldest first. ČHMÚ joins its radar with gauges, so this is
 * measured, but not by an instrument at the place: over a day with 7 mm it was 0.8 mm off next to a gauge. The forecast
 * for the same hours was 2.2 mm off. Null is an hour without a sum.
 */
export type FallenRain = {
  /** End of the last hour. */
  until: string
  hourlyMm: (number | null)[]
}

/** Millimetres that fell before `until`. */
export type Fallen = { mm: number; until: number }

/** Less would be written as "0,0 mm". */
export const MIN_SHOWN_MM = 0.05

function sumOf(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0)
}

/** Null when an hour is missing, or the sum could be anything less than the truth, and in an old answer kept for offline use. */
export function fallenInLastHours(fallen: FallenRain | null | undefined, now: number): Fallen | null {
  if (!fallen || fallen.hourlyMm.includes(null) || now - Date.parse(fallen.until) > MAX_AGE_MS) return null
  return { mm: sumOf(fallen.hourlyMm as number[]), until: Date.parse(fallen.until) }
}

function withMeasured(hour: HourlyPoint, precipMm: number): HourlyPoint {
  return {
    ...hour,
    precipMm,
    isMeasured: true,
    calculations: () => {
      const models = hour.calculations()
      return { ...models, precipMm: { ...models.precipMm, result: precipMm, isMeasured: true } }
    },
  }
}

/**
 * Puts the measured rain in the place of the forecast for hours that are over, and into the total of their day. A day with
 * an hour nobody measured stays as it was, or a part of its forecast would pass for a measurement.
 */
export function applyFallenRain(days: ForecastDay[], fallen: FallenRain | null | undefined): ForecastDay[] {
  if (!fallen) return days
  const until = Date.parse(fallen.until)
  const measuredIn = (hour: HourlyPoint) => fallen.hourlyMm[fallen.hourlyMm.length - (until - hour.time.getTime()) / HOUR_MS]
  return days.map((day) => {
    const isOver = (hour: HourlyPoint) => hour.time.getTime() < until
    const past = day.hours.filter(isOver)
    if (!past.length || past.some((hour) => measuredIn(hour) == null)) return day
    const hours = day.hours.map((hour) => (isOver(hour) ? withMeasured(hour, measuredIn(hour)!) : hour))
    const correction = sumOf(past.map((hour) => measuredIn(hour)! - (hour.precipMm ?? 0)))
    return { ...day, hours, precipSum: day.precipSum == null ? null : Math.max(0, day.precipSum + correction) }
  })
}

/**
 * In every fourth hour with rain in a gauge the sum is zero, mostly where the gauge caught 0.1 or 0.2 mm. So the driest
 * thing to say is "almost".
 */
export function fallenText({ mm, until }: Fallen, timeZone?: string) {
  const time = `do ${formatClock(new Date(until), timeZone)}`
  return mm < MIN_SHOWN_MM ? `${time} téměř bez srážek` : `asi ${formatRainAmount(mm)} spadlo ${time}`
}
