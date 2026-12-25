import { describe, expect, it } from 'vitest'
import { buildMergedForecastDays } from './hourlyForecast'
import { weekendChoice } from './weekendChoice'

const timeZone = 'Europe/Prague'
/** Thursday. */
const START = Date.parse('2026-10-08T00:00:00+02:00')
const at = (day: number, hour: number) => START + (day * 24 + hour) * 3_600_000

type Rain = Record<number, { hours: number[]; mm?: number; probability?: number }>

function week(rain: Rain, { temperature = 12 } = {}) {
  const steps = Array.from({ length: 7 * 24 }, (_, index) => {
    const wet = rain[Math.floor(index / 24)]?.hours.includes(index % 24) ? rain[Math.floor(index / 24)] : null
    return {
      time: new Date(START + index * 3_600_000).toISOString(),
      temperature,
      precipitation: wet ? (wet.mm ?? 1) : 0,
      precipitationProbability: wet ? (wet.probability ?? 90) : 0,
      weatherCode: wet ? 63 : 1,
    }
  })
  return buildMergedForecastDays({ forecastSeries: [{ id: 'a', weight: 1, kind: 'steps', data: { steps } }] }).days
}

const FRIDAY = 1, SATURDAY = 2, SUNDAY = 3
const AFTERNOON = { hours: [12, 13, 14, 15] }
const choice = (rain: Rain, now = at(0, 9), options = {}) => weekendChoice({ days: week(rain, options), now, timeZone })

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
