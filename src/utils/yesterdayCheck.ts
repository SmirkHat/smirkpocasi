import { formatDegrees } from './formatters'
import { DEFAULT_TIME_ZONE, dayKey } from './hourlyForecast'

const DAY_MS = 24 * 60 * 60 * 1000

/** Early afternoon, close to the warmest hour all year. The sentence says "ve 14:00", so another hour needs another word. */
export const COMPARED_HOUR = 14
/** The event the benchmark scores. */
const RAIN_WAS_FORECAST_FROM_MM = 0.5
/** Lower than for the forecast, because two tips of the gauge already made somebody wet. */
const IT_RAINED_FROM_MM = 0.2

export type YesterdayCheck = {
  date: string
  station: string
  temperature: { forecast: number; measured: number }
  /** Millimetres between 8:00 and 20:00. Null where the station has no trustworthy gauge, or near frost. */
  rain: { forecast: number | null; measured: number | null }
}

export function previousDay(day: string) {
  return new Date(Date.parse(day) - DAY_MS).toISOString().slice(0, 10)
}

function rainSentence({ forecast, measured }: YesterdayCheck['rain']) {
  if (forecast === null || measured === null) return ''
  const expected = forecast >= RAIN_WAS_FORECAST_FROM_MM
  const rained = measured >= IT_RAINED_FROM_MM
  return ` Pršet ${expected ? 'mělo' : 'nemělo'}${expected === rained ? ' a' : ', ale'} ${rained ? 'pršelo' : 'nepršelo'}.`
}

/** An answer from before midnight still tells of the day before yesterday. */
export function isFromYesterday({ date }: YesterdayCheck, now: number) {
  return date === previousDay(dayKey(new Date(now), DEFAULT_TIME_ZONE))
}

/** "Včera ve 14:00 mělo být 6° a bylo 7°. Pršet nemělo a nepršelo." Misses are said as plainly as hits. */
export function yesterdaySentence({ temperature, rain }: YesterdayCheck) {
  const [forecast, measured] = [temperature.forecast, temperature.measured].map(formatDegrees)
  const outcome = forecast === measured ? 'také bylo' : `bylo ${measured}`
  return `Včera ve ${COMPARED_HOUR}:00 mělo být ${forecast} a ${outcome}.${rainSentence(rain)}`
}
