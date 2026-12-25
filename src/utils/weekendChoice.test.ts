import { describe, expect, it } from 'vitest'
import { buildMergedForecastDays } from './hourlyForecast'
import { weekendChoice } from './weekendChoice'

const timeZone = 'Europe/Prague'
/** Thursday. */
const START = Date.parse('2026-10-08T00:00:00+02:00')
const at = (day: number, hour: number) => START + (day * 24 + hour) * 3_600_000

type Rain = Record<number, { hours: number[]; mm?: number; probability?: number }>

function week(rain: Rain, { temperature = 12, wind = () => 10 }: { temperature?: number; wind?: (day: number, hour: number) => number } = {}) {
  const steps = Array.from({ length: 7 * 24 }, (_, index) => {
    const wet = rain[Math.floor(index / 24)]?.hours.includes(index % 24) ? rain[Math.floor(index / 24)] : null
    return {
      time: new Date(START + index * 3_600_000).toISOString(),
      temperature,
      precipitation: wet ? (wet.mm ?? 1) : 0,
      precipitationProbability: wet ? (wet.probability ?? 90) : 0,
      weatherCode: wet ? 63 : 1,
      windSpeed: wind(Math.floor(index / 24), index % 24),
    }
  })
  return buildMergedForecastDays({ forecastSeries: [{ id: 'a', weight: 1, kind: 'steps', data: { steps } }] }).days
}

const FRIDAY = 1, SATURDAY = 2, SUNDAY = 3
const AFTERNOON = { hours: [12, 13, 14, 15] }
const choice = (rain: Rain, now = at(0, 9), options = {}, warnings: Array<{ onset?: string | null; expires?: string | null }> = []) =>
  weekendChoice({ days: week(rain, options), now, timeZone, warnings })

describe('weekendChoice', () => {
  it('names the dry day when the other one is wet', () => {
    expect(choice({ [SUNDAY]: AFTERNOON })).toBe('Na ven je lepší sobota, v neděli má pršet.')
    expect(choice({ [SATURDAY]: AFTERNOON }, at(FRIDAY, 20))).toBe('Na ven je lepší neděle, v sobotu má pršet.')
  })

  it('speaks of today and tomorrow on Saturday morning and stops when it is too late to choose', () => {
    const days = (rain: Rain) => week(rain).slice(SATURDAY)
    expect(weekendChoice({ days: days({ [SUNDAY]: AFTERNOON }), now: at(SATURDAY, 8), timeZone })).toBe('Na ven je lepší dnešek, zítra má pršet.')
    expect(weekendChoice({ days: days({ [SATURDAY]: AFTERNOON }), now: at(SATURDAY, 8), timeZone })).toBe('Na ven je lepší zítřek, dnes má pršet.')
    expect(weekendChoice({ days: days({ [SUNDAY]: AFTERNOON }), now: at(SATURDAY, 10), timeZone })).toBeNull()
  })

  it('needs a clear difference', () => {
    expect(choice({})).toBeNull()
    expect(choice({ [SATURDAY]: AFTERNOON, [SUNDAY]: AFTERNOON })).toBeNull()
    expect(choice({ [SUNDAY]: { hours: [12], mm: 1.5 } })).toBeNull()
    expect(choice({ [SATURDAY]: { hours: [15], mm: 0.1, probability: 45 }, [SUNDAY]: AFTERNOON })).toBeNull()
  })

  it('cares about the hours people are out, not about the night', () => {
    expect(choice({ [SATURDAY]: { hours: [1, 2, 3] }, [SUNDAY]: AFTERNOON })).toBe('Na ven je lepší sobota, v neděli má pršet.')
    expect(choice({ [SUNDAY]: { hours: [0, 1, 2, 3, 22, 23] } })).toBeNull()
  })

  it('does not send anybody out on a day ČHMÚ warns of', () => {
    const warned = (from: number | null, to: number | null) =>
      choice({ [SUNDAY]: AFTERNOON }, at(FRIDAY, 9), {}, [{ onset: from && new Date(from).toISOString(), expires: to && new Date(to).toISOString() }])
    expect(warned(at(SATURDAY, 3), at(SATURDAY, 18))).toBeNull()
    expect(warned(at(FRIDAY, 20), at(SATURDAY, 1))).toBeNull()
    expect(warned(at(FRIDAY, 6), null)).toBeNull()
    expect(warned(null, null)).toBeNull()
    // Over before the day begins, or only on the day nobody is sent to.
    expect(warned(at(FRIDAY, 6), at(SATURDAY, 0))).toMatch(/^Na ven je lepší sobota/)
    expect(warned(at(SUNDAY, 0), at(SUNDAY, 20))).toMatch(/^Na ven je lepší sobota/)
  })

  it('does not call a stormy day the better one, however dry it is', () => {
    const windyAt = (day: number, hour: number, speed: number) => ({ wind: (d: number, h: number) => (d === day && h === hour ? speed : 10) })
    expect(choice({ [SUNDAY]: AFTERNOON }, at(FRIDAY, 9), windyAt(SATURDAY, 14, 25))).toBeNull()
    expect(choice({ [SUNDAY]: AFTERNOON }, at(FRIDAY, 9), windyAt(SATURDAY, 14, 24))).not.toBeNull()
    expect(choice({ [SUNDAY]: AFTERNOON }, at(FRIDAY, 9), windyAt(SATURDAY, 3, 40))).not.toBeNull()
    expect(choice({ [SUNDAY]: AFTERNOON }, at(FRIDAY, 9), windyAt(SUNDAY, 14, 40))).not.toBeNull()
  })

  it('leaves snow to the taste of the visitor', () => {
    expect(choice({ [SUNDAY]: AFTERNOON }, at(0, 9), { temperature: 1 })).toBeNull()
  })

  it('says nothing earlier in the week or when a day is missing', () => {
    const days = week({ [SUNDAY]: AFTERNOON })
    expect(weekendChoice({ days: [week({})[5], ...days], now: at(-1, 9), timeZone })).toBeNull()
    expect(weekendChoice({ days: days.slice(0, 3), now: at(0, 9), timeZone })).toBeNull()
    expect(weekendChoice({ days: [], now: at(0, 9), timeZone })).toBeNull()
  })
})
