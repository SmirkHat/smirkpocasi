import { describe, expect, it } from 'vitest'
import type { ForecastDay } from './hourlyForecast'
import { withNowcast } from './nowcastHours'
import { rainNowcast } from './rainNowcast'
import { hourlyRainSteps, isWetHour, joinRainSteps, rainOutlook } from './rainOutlook'

const HOUR = 3_600_000
const MIDNIGHT = Date.parse('2026-12-24T23:00:00Z')

const calculation = { method: 'weighted-mean' as const, result: null, inputs: [] }
const calculations = () => ({ temperature: calculation, precipMm: calculation, precipProb: calculation, windSpeed: calculation, windDirection: calculation })

function day(precipMm: number[], precipProb: number): ForecastDay {
  const hours = precipMm.map((mm, hour) => ({
    key: String(hour), dayKey: '2026-12-25', time: new Date(MIDNIGHT + hour * HOUR), temperature: 6, precipMm: mm, precipProb,
    windSpeed: null, windDirection: null, weatherCode: 3, sources: [], calculations,
  }))
  return { key: '2026-12-25', date: new Date(MIDNIGHT), tempMin: 5, tempMax: 8, precipSum: precipMm.reduce((a, b) => a + b, 0), weatherCode: 3, hours }
}

/** Ten-minute steps from 1:35. */
const steps = (mm: number, probability: number) =>
  Array.from({ length: 12 }, (_, index) => ({ time: new Date(MIDNIGHT + HOUR * 1.5 + (5 + index * 10) * 60_000), minutes: 10, mm, probability }))

describe('withNowcast', () => {
  it('replaces the covered part of each hour and keeps the rest', () => {
    const [refined] = withNowcast([day([0.6, 0.6, 0.6, 0.6, 0.6], 40)], steps(0.05, 50))
    // 1:35-3:35 is covered: 25 minutes of the first hour, all of the second, 35 of the third.
    expect(refined.hours.map((hour) => Number(hour.precipMm!.toFixed(3)))).toEqual([0.6, 0.475, 0.3, 0.425, 0.6])
    expect(refined.hours.map((hour) => hour.precipProb)).toEqual([40, 50, 50, 50, 40])
    expect(refined.precipSum).toBeCloseTo(0.6 + 0.475 + 0.3 + 0.425 + 0.6)
  })

  it('draws no rain in hours the sentence calls dry', () => {
    // Praha on 25 December 2026 at 1:35: a faint echo, and models with 0.2 mm and 54 % for the hour at 2:00.
    const now = MIDNIGHT + 95 * 60_000
    const forecast = [day([0.1, 0.1, 0.22, 0.15, 0.1, 0.1, 0, 0, 0, 0, 0, 0], 54)]
    const radar = { observedAt: new Date(now).toISOString(), steps: Array.from({ length: 12 }, () => ({ logOdds: -4.5, mmPerHour: 0.2 })) }
    const near = rainNowcast(radar, forecast[0].hours, now)
    expect(rainOutlook({ steps: joinRainSteps(near, hourlyRainSteps(forecast[0].hours)), now })?.wet).toBe(false)
    expect(forecast[0].hours.filter(isWetHour)).toHaveLength(1)
    expect(withNowcast(forecast, near)[0].hours.filter(isWetHour)).toHaveLength(0)
  })

  it('raises the chance of an hour to that of its likeliest ten minutes', () => {
    const [refined] = withNowcast([day([0, 0, 0], 10)], steps(0.2, 70))
    expect(refined.hours[1]).toMatchObject({ precipProb: 70 })
    expect(refined.hours[1].precipMm).toBeCloseTo(0.5)
    expect(refined.hours[0].precipProb).toBe(10)
  })

  it('names the source of the new number in the calculation', () => {
    const [refined] = withNowcast([day([0, 0, 1], 80)], steps(0.05, 50))
    expect(refined.hours[2].calculations().precipMm).toMatchObject({ result: refined.hours[2].precipMm, isRefinedByRadar: true })
    expect(refined.hours[0].calculations().precipMm).not.toHaveProperty('isRefinedByRadar')
  })

  it('changes nothing without a ten-minute forecast', () => {
    const days = [day([1, 1], 50)]
    expect(withNowcast(days, [])).toBe(days)
  })
})
