import type { HourlyPoint } from './hourlyForecast'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
export const STEP_MINUTES = 10
const STEP_MS = STEP_MINUTES * MINUTE_MS
/** With an older radar picture the hourly forecast alone is the better answer. */
const MAX_RADAR_AGE_MS = 25 * MINUTE_MS

/** What the radar forecast says about ten minutes at one place. */
export type EchoStep = {
  /** Radar's share of the log-odds of rain. */
  logOdds: number
  mmPerHour: number
}

/** `steps` start at `observedAt` and follow each other by ten minutes. */
export type RadarRain = { observedAt: string; steps: EchoStep[] }

/** Fits `RainStep` of rainOutlook.ts. */
export type RainNowcastStep = {
  time: Date
  minutes: number
  /** Expected amount, with the dry outcomes averaged in. */
  mm: number
  /**
   * Percent. It rains in a step when a gauge collects 0.1 mm in it, or did within 20 minutes both before and after it.
   * Smaller than the chance for a whole hour around it, so the two need different limits.
   */
  probability: number
  /** Taken over from the hourly forecast: amount and chance belong to its hour, not to a radar step. */
  restOfHour?: boolean
  /** When that hour began. */
  hourStart?: Date
}

/** Parts of the surroundings covered by echo of at least `dbz`; the weights in BLEND follow this order. */
export const ECHO_FEATURES = [
  { dbz: 8, radiusKm: 3 },
  { dbz: 16, radiusKm: 3 },
  { dbz: 28, radiusKm: 3 },
  { dbz: 16, radiusKm: 15 },
]

/**
 * How radar and the hourly forecast share the odds of rain, and its amount, by minutes ahead. Logistic regression on
 * 84 days between December 2025 and November 2026 at 15 ČHMÚ gauges, above 2 °C, with OPERA radar moved along its own
 * motion. On days left out of the fit it rained in 24 % of the steps given 15-30 %, in 36 % of those given 30-45 % and
 * in 65 % of those given 60-80 %. Radar rates are about three times what gauges collect, so amounts lean on the models.
 */
const BLEND = [
  { until: 10, bias: -7.123, echo: [3.356, 1.348, 2.231, -0.387], amount: 0.009, chance: 3.909, radarMm: 0.32, modelMm: 0.3 },
  { until: 20, bias: -6.967, echo: [3.136, 1.056, 2.143, -0.018], amount: 0.086, chance: 3.651, radarMm: 0.32, modelMm: 0.3 },
  { until: 30, bias: -6.853, echo: [2.894, 0.766, 1.747, 0.558], amount: 0.181, chance: 3.224, radarMm: 0.32, modelMm: 0.3 },
  { until: 40, bias: -6.567, echo: [2.483, 0.175, 1.279, 1.428], amount: 0.188, chance: 3.326, radarMm: 0.12, modelMm: 0.71 },
  { until: 60, bias: -6.259, echo: [1.977, -0.352, 0.985, 1.934], amount: 0.304, chance: 3.178, radarMm: 0.12, modelMm: 0.71 },
  { until: 90, bias: -5.947, echo: [1.354, -0.744, 0.585, 2.262], amount: 0.397, chance: 3.393, radarMm: 0.05, modelMm: 0.85 },
  { until: 120, bias: -5.776, echo: [1.209, -0.985, 0.335, 1.988], amount: 0.479, chance: 3.658, radarMm: 0.02, modelMm: 0.9 },
]

/**
 * Added to the log-odds of every step, because BLEND was fitted on OPERA radar and ČHMÚ's pictures show less echo for
 * the same rain: on the same cases a chance of 22 % meant 21 % with OPERA and 33 % with ČHMÚ. An independent check on
 * 18-24 December 2026 (99 gauges, about three episodes, all winter) asked for 1.0 in total and 0.6 to 1.9 on single
 * days; half of it is taken. **Fit BLEND on ČHMÚ's own pictures after the summer of 2027 and remove this.**
 */
const CHMI_PICTURE_LOG_ODDS = 0.5

function blendFor(step: number) {
  return BLEND.find(({ until }) => (step + 1) * STEP_MINUTES <= until)
}

/** `shares` in the order of ECHO_FEATURES. */
export function echoLogOdds(step: number, shares: number[]) {
  const blend = blendFor(step)
  if (!blend) throw new Error('The rain nowcast ends after two hours.')
  return blend.echo.reduce((sum, weight, index) => sum + weight * Math.sqrt(shares[index]), blend.bias)
}

const SMALLEST_AMOUNT_MM = 0.02

function modelLogOdds(blend: (typeof BLEND)[number], mm: number, chance: number) {
  return blend.amount * Math.log(Math.max(mm, SMALLEST_AMOUNT_MM) / SMALLEST_AMOUNT_MM) + (blend.chance * chance) / 100
}

type RainHour = Pick<HourlyPoint, 'time' | 'precipMm' | 'precipProb'> & Partial<Pick<HourlyPoint, 'temperature'>>

/**
 * °C. All evaluated cases were warmer. Up to here light snow is so faint on the radar that a dry picture proves
 * nothing, and the blend announced heavy snowfall an hour and a half late.
 */
const RADAR_SEES_ABOVE = 2

function isTooCold(hour: RainHour) {
  return hour.temperature != null && hour.temperature <= RADAR_SEES_ABOVE
}

function hourWithRainAt(hours: RainHour[], time: number) {
  return hours.find((hour) => hour.time.getTime() <= time && time < hour.time.getTime() + HOUR_MS)
}

/** The hourly forecast from `from` to `to`, cut at full hours. */
function hourlySteps(hours: RainHour[], from: number, to: number): RainNowcastStep[] {
  return hours.flatMap((hour) => {
    const start = Math.max(from, hour.time.getTime())
    const minutes = (Math.min(to, hour.time.getTime() + HOUR_MS) - start) / MINUTE_MS
    if (minutes <= 0) return []
    return [{ time: new Date(start), minutes, mm: (hour.precipMm! * minutes) / 60, probability: hour.precipProb!, restOfHour: true, hourStart: hour.time }]
  })
}

/**
 * Keeps the radar out of the cold hours. The source changes once at most, even when the temperature crosses the limit
 * back and forth, because rain would stop and start again in the sentence with every change.
 */
function onlyWhereRadarSees(steps: RainNowcastStep[], hours: RainHour[]) {
  // A step may reach over a full hour. It must not carry the radar into a cold one.
  const isCold = steps.map(({ time }) =>
    [time.getTime(), time.getTime() + STEP_MS - 1].some((moment) => {
      const hour = hourWithRainAt(hours, moment)
      return hour !== undefined && isTooCold(hour)
    }),
  )
  const firstCold = isCold.indexOf(true)
  if (firstCold < 0) return steps
  if (firstCold > 0) return steps.slice(0, firstCold)

  const warm = steps.slice(isCold.lastIndexOf(true) + 1)
  return warm.length ? [...hourlySteps(hours, steps[0].time.getTime(), warm[0].time.getTime()), ...warm] : []
}

/**
 * Rain in ten-minute steps for up to two hours, from radar and the hourly forecast together, which was better than
 * either alone at every distance ahead. Empty without a fresh picture; it ends where one of the two sources does, and
 * hours too cold for the radar are left to the forecast.
 */
export function rainNowcast(radar: RadarRain | null | undefined, hours: RainHour[], now: number): RainNowcastStep[] {
  const observedAt = Date.parse(radar?.observedAt ?? '')
  if (!radar || !(now - observedAt <= MAX_RADAR_AGE_MS)) return []

  const steps: RainNowcastStep[] = []
  for (const [index, echo] of radar.steps.entries()) {
    const start = observedAt + index * STEP_MS
    const hour = hourWithRainAt(hours, start + STEP_MS / 2)
    const blend = blendFor(index)
    if (!blend || hour?.precipMm == null || hour.precipProb == null) {
      // Right after midnight the picture still belongs to an hour of yesterday, which the page no longer has.
      if (steps.length) break
      continue
    }

    const logOdds = echo.logOdds + modelLogOdds(blend, hour.precipMm, hour.precipProb) + CHMI_PICTURE_LOG_ODDS
    const mmPerHour = blend.radarMm * echo.mmPerHour + blend.modelMm * hour.precipMm
    steps.push({
      time: new Date(start),
      minutes: STEP_MINUTES,
      mm: (mmPerHour * STEP_MINUTES) / 60,
      probability: 100 / (1 + Math.exp(-logOdds)),
    })
  }
  return onlyWhereRadarSees(steps, hours)
}

/**
 * Percent. The chance that a gauge collects 0.1 mm in the part of a clock hour that these steps cover, all of them from
 * `rainNowcast`. Rain that misses the likeliest ten minutes can still come in the others: over 84 days, hours whose
 * highest step said 22 % were wet in 43 %. One factor on the odds of that step brings every class of whole hours
 * within 4 points, on days left out of the fit. It is below one for a single step, because a step also counts the
 * pauses between two tips of the gauge as rain.
 */
export function chanceOverSteps(steps: { probability: number | null }[]) {
  const highest = Math.max(0, ...steps.map((step) => step.probability ?? 0))
  const factor = 0.36 + 0.34 * steps.length
  return (100 * factor * highest) / (100 - highest + factor * highest)
}
