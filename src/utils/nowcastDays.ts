import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { chanceOverSteps } from './rainNowcast'
import { type RainStep, hourlyRainSteps, isUnsure, isWet, joinRainSteps } from './rainOutlook'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

/** From this chance on, calling a covered hour wet was right most often: CSI 0.576 over 84 days. */
const WET_HOUR_CHANCE = 40

const stepEnd = (step: RainStep) => step.time.getTime() + step.minutes * MINUTE_MS

const sumMm = (steps: RainStep[]) => steps.reduce((sum, step) => sum + (step.mm ?? 0), 0)
const withoutRain = (step: RainStep) => ({ ...step, mm: 0 })

/**
 * `inside` holds the ten-minute steps within the hour and, behind the last one, the rest of the hourly forecast.
 * `steps` are the same ones with the amounts that count, `pastMm` is what the forecast had for minutes already over.
 */
function withNowcast(hour: HourlyPoint, inside: RainStep[], now: number) {
  const rest = inside.find((step) => step.restOfHour)
  // Rain that has already passed says nothing about the rest of the hour.
  const ahead = inside.filter((step) => !step.restOfHour && stepEnd(step) > now)
  const chance = chanceOverSteps(ahead)
  const precipProb = rest ? Math.max(chance, hour.precipProb ?? 0) : chance

  let rain: HourlyPoint['rain'] = 'dry'
  if (ahead.some((step) => isWet(step) && !isUnsure(step)) || (rest && isWet(rest))) rain = 'wet'
  else if (chance >= WET_HOUR_CHANCE) rain = 'unsure'

  // The models spread their millimetres over the whole hour, also over the ten minutes that the radar calls dry. Only
  // in an hour that may be wet without any such step nobody knows where the rain belongs.
  const isSpread = rain === 'unsure' && !ahead.some(isWet)
  const steps = inside.map((step) => (step.restOfHour || isWet(step) || (isSpread && ahead.includes(step)) ? step : withoutRain(step)))
  const passed = steps.filter((step) => !step.restOfHour && stepEnd(step) <= now)
  const precipMm = sumMm(steps) - sumMm(passed)
  const uncoveredMinutes = Math.max(0, 60 - inside.reduce((sum, step) => sum + step.minutes, 0))
  const pastMm = sumMm(passed) + ((hour.precipMm ?? 0) * uncoveredMinutes) / 60

  const updated: HourlyPoint = {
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
  return { hour: updated, steps, pastMm }
}

function startsWithin(step: RainStep, hour: HourlyPoint) {
  const offset = step.time.getTime() - hour.time.getTime()
  return offset >= 0 && offset < HOUR_MS
}

/**
 * Puts the rain nowcast into the forecast: `days` for the strip and the week, `steps` for the sentence. The nowcast
 * is made from radar and models together, so with the models alone in the strip "začne pršet" could stand above an
 * hour with 9 % and a dry icon. An hour in progress keeps only the rain that is still to come, and the total of the
 * day keeps the rest.
 */
export function applyNowcast(days: ForecastDay[], nowcast: RainStep[], now: number): { days: ForecastDay[]; steps: RainStep[] } {
  const hourly = hourlyRainSteps(days.flatMap((day) => day.hours))
  if (!nowcast.length) return { days, steps: hourly }
  const from = nowcast[0].time.getTime()
  const until = stepEnd(nowcast.at(-1)!)
  const steps = joinRainSteps(nowcast, hourly)
  const counted = new Map<RainStep, RainStep>()

  const shownDays = days.map((day) => {
    let added = 0
    const hours = day.hours.map((hour) => {
      const start = hour.time.getTime()
      if (start + HOUR_MS <= Math.max(from, now) || start >= until) return hour
      const inside = steps.filter((step) => startsWithin(step, hour))
      // In the cold the nowcast hands the hourly forecast through, and that is what the hour holds already.
      if (!inside.some((step) => !step.restOfHour)) return hour
      const updated = withNowcast(hour, inside, now)
      inside.forEach((step, index) => counted.set(step, updated.steps[index]))
      added += (updated.hour.precipMm ?? 0) + updated.pastMm - (hour.precipMm ?? 0)
      return updated.hour
    })
    return { ...day, hours, precipSum: day.precipSum == null ? null : Math.max(0, day.precipSum + added) }
  })

  const updatedHours = shownDays.flatMap((day) => day.hours).filter((hour) => hour.rain)
  return {
    days: shownDays,
    // The sentence has to know what the strip shows: the same amounts, the highest chance, and an hour that may be wet.
    steps: steps.map((step) => {
      const hour = updatedHours.find((updated) => startsWithin(step, updated))
      return hour ? { ...counted.get(step)!, hourProbability: hour.precipProb, hourMayBeWet: hour.rain !== 'dry' } : step
    }),
  }
}
