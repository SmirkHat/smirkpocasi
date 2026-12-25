import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { chanceOverSteps } from './rainNowcast'
import { type RainStep, hourlyRainSteps, isUnsure, isWet, joinRainSteps } from './rainOutlook'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

/** From this chance on, calling a covered hour wet was right most often: CSI 0.576 over 84 days. */
const WET_HOUR_CHANCE = 40

const stepEnd = (step: RainStep) => step.time.getTime() + step.minutes * MINUTE_MS

/** `inside` holds the ten-minute steps within the hour and, behind the last one, the rest of the hourly forecast. */
function withNowcast(hour: HourlyPoint, inside: RainStep[], now: number): HourlyPoint {
  // The part of the hour in progress that no step covers keeps what the hourly forecast gave it.
  const covered = inside.reduce((sum, step) => sum + step.minutes, 0)
  const precipMm = inside.reduce((sum, step) => sum + (step.mm ?? 0), ((hour.precipMm ?? 0) * Math.max(0, 60 - covered)) / 60)

  const rest = inside.find((step) => step.restOfHour)
  // Rain that has already passed says nothing about the rest of the hour.
  const ahead = inside.filter((step) => !step.restOfHour && stepEnd(step) > now)
  const chance = chanceOverSteps(ahead)
  const precipProb = rest ? Math.max(chance, hour.precipProb ?? 0) : chance

  let rain: HourlyPoint['rain'] = 'dry'
  if (ahead.some((step) => isWet(step) && !isUnsure(step)) || (rest && isWet(rest))) rain = 'wet'
  else if (chance >= WET_HOUR_CHANCE) rain = 'unsure'

  return {
    ...hour,
    precipMm,
    precipProb,
    rain,
    calculations: () => {
      const models = hour.calculations()
      return {
        ...models,
        precipMm: { ...models.precipMm, result: precipMm, withRadar: true },
        precipProb: { ...models.precipProb, result: precipProb, withRadar: true },
      }
    },
  }
}

function startsWithin(step: RainStep, hour: HourlyPoint) {
  const offset = step.time.getTime() - hour.time.getTime()
  return offset >= 0 && offset < HOUR_MS
}

/**
 * Puts the rain nowcast into the forecast: `days` for the strip and the week, `steps` for the sentence. The nowcast
 * is made from radar and models together, so with the models alone in the strip "začne pršet" could stand above an
 * hour with 9 % and a dry icon.
 */
export function applyNowcast(days: ForecastDay[], nowcast: RainStep[], now: number): { days: ForecastDay[]; steps: RainStep[] } {
  const hourly = hourlyRainSteps(days.flatMap((day) => day.hours))
  if (!nowcast.length) return { days, steps: hourly }
  const from = nowcast[0].time.getTime()
  const until = stepEnd(nowcast.at(-1)!)
  const steps = joinRainSteps(nowcast, hourly)

  const shownDays = days.map((day) => {
    let added = 0
    const hours = day.hours.map((hour) => {
      const start = hour.time.getTime()
      if (start + HOUR_MS <= Math.max(from, now) || start >= until) return hour
      const inside = steps.filter((step) => startsWithin(step, hour))
      // In the cold the nowcast hands the hourly forecast through, and that is what the hour holds already.
      if (!inside.some((step) => !step.restOfHour)) return hour
      const updated = withNowcast(hour, inside, now)
      added += (updated.precipMm ?? 0) - (hour.precipMm ?? 0)
      return updated
    })
    return { ...day, hours, precipSum: day.precipSum == null ? null : Math.max(0, day.precipSum + added) }
  })

  const updatedHours = shownDays.flatMap((day) => day.hours).filter((hour) => hour.rain)
  return {
    days: shownDays,
    // The sentence has to know what the strip shows: the highest chance, and an hour that may be wet.
    steps: steps.map((step) => {
      const hour = updatedHours.find((updated) => startsWithin(step, updated))
      return hour ? { ...step, hourProbability: hour.precipProb, hourMayBeWet: hour.rain !== 'dry' } : step
    }),
  }
}
