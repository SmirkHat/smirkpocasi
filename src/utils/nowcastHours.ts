import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import type { RainNowcastStep } from './rainNowcast'
import { isWet } from './rainOutlook'

const MINUTE_MS = 60_000
const MINUTES_PER_HOUR = 60

function minutesInHour(step: RainNowcastStep, hour: HourlyPoint) {
  const [hourStart, stepStart] = [hour.time.getTime(), step.time.getTime()]
  const start = Math.max(hourStart, stepStart)
  const end = Math.min(hourStart + MINUTES_PER_HOUR * MINUTE_MS, stepStart + step.minutes * MINUTE_MS)
  return Math.max(0, end - start) / MINUTE_MS
}

function refineHour(hour: HourlyPoint, steps: RainNowcastStep[]): HourlyPoint {
  const parts = steps.map((step) => ({ step, minutes: minutesInHour(step, hour) })).filter(({ minutes }) => minutes > 0)
  if (!parts.length || hour.precipMm == null || hour.precipProb == null) return hour

  const covered = parts.reduce((sum, { minutes }) => sum + minutes, 0)
  // A step the sentence calls dry counts as dry here too, like in the ten-minute bars.
  const fromSteps = parts.reduce((sum, { step, minutes }) => sum + (isWet(step) ? (step.mm * minutes) / step.minutes : 0), 0)
  const precipMm = (hour.precipMm * (MINUTES_PER_HOUR - covered)) / MINUTES_PER_HOUR + fromSteps
  return {
    ...hour,
    precipMm,
    // Rain within an hour cannot be less likely than rain within ten minutes of it.
    precipProb: Math.max(hour.precipProb, ...parts.map(({ step }) => step.probability)),
    calculations: () => {
      const calculations = hour.calculations()
      return { ...calculations, precipMm: { ...calculations.precipMm, result: precipMm, isRefinedByRadar: true } }
    },
  }
}

/**
 * The days with the ten-minute forecast in the hours it covers. Against gauges it beat the hourly one at every distance
 * ahead, and the sentence about rain speaks from it. Without this the strip drew rain at 2:00 under "nejspíš bez deště".
 */
export function withNowcast(days: ForecastDay[], steps: RainNowcastStep[]): ForecastDay[] {
  if (!steps.length) return days
  return days.map((day) => {
    const hours = day.hours.map((hour) => refineHour(hour, steps))
    const change = hours.reduce((sum, hour, index) => sum + (hour.precipMm ?? 0) - (day.hours[index].precipMm ?? 0), 0)
    return change === 0 ? day : { ...day, hours, precipSum: day.precipSum == null ? null : Math.max(0, day.precipSum + change) }
  })
}
