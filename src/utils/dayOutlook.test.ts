import { describe, expect, it } from 'vitest'
import { dayOutlook, dayRainTotal, temperatureRange } from './dayOutlook'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { isWetHour, rainOutlook, hourlyRainSteps, upcomingHours } from './rainOutlook'

const HOUR = 3_600_000
const MIDNIGHT = Date.parse('2026-12-24T00:00:00+01:00')
const ZONE = 'Europe/Prague'
const at = (hour: number, minute = 0) => MIDNIGHT + hour * HOUR + minute * 60_000

type Hour = Partial<Pick<HourlyPoint, 'temperature' | 'precipMm' | 'precipProb' | 'weatherCode'>>

function day(change: Record<number, Hour> = {}): ForecastDay {
  const hours = Array.from({ length: 24 }, (_, hour) => ({
    key: String(hour),
    dayKey: '2026-12-24',
    time: new Date(at(hour)),
    temperature: 5,
    precipMm: 0.02,
    precipProb: 6,
    weatherCode: 3,
    windSpeed: null,
    windDirection: null,
    sources: [],
    calculations: () => null as never,
    ...change[hour],
  }))
  const temperatures = hours.map((hour) => hour.temperature!)
  return {
    key: '2026-12-24',
    date: new Date(at(12)),
    tempMin: Math.min(...temperatures),
    tempMax: Math.max(...temperatures),
    precipSum: hours.reduce((sum, hour) => sum + (hour.precipMm ?? 0), 0),
    weatherCode: 53,
    hours,
  }
}

const wetMorning = day({
  6: { precipMm: 3, precipProb: 95, weatherCode: 63 },
  7: { precipMm: 2, precipProb: 90, weatherCode: 61 },
  14: { temperature: 8 },
  23: { precipProb: 18 },
})

describe('dayOutlook', () => {
  it('takes every number of a started day from the hours that are left', () => {
    expect(dayOutlook(wetMorning, at(22, 28), ZONE)).toEqual({
      partial: true,
      tempMin: 5,
      tempMax: 5,
      probability: 18,
      amount: null,
      weatherCode: 3,
      rainPart: null,
    })
  })

  it('describes the whole day before it starts', () => {
    const outlook = dayOutlook(wetMorning, at(-2), ZONE)
    expect(outlook).toMatchObject({ partial: false, tempMax: 8, probability: 95, weatherCode: 63, rainPart: 'ráno' })
    expect(outlook.amount).toBeCloseTo(5.44)
  })

  it('keeps extremes the day puts between the full hours, while they are still ahead', () => {
    const corrected = { ...wetMorning, tempMin: 4.6, tempMax: 8.4 }
    expect(dayOutlook(corrected, at(10), ZONE)).toMatchObject({ tempMin: 4.6, tempMax: 8.4 })
    expect(dayOutlook(corrected, at(16), ZONE)).toMatchObject({ tempMin: 4.6, tempMax: 5 })
    expect(temperatureRange([corrected], corrected.hours.slice(10, 16))).toEqual({ min: 4.6, max: 8.4 })
    expect(temperatureRange([], [])).toEqual({ min: null, max: null })
  })

  it('is never less likely to be wet than one of its remaining hours, at any time of day', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const now = at(hour, 40)
      const outlook = dayOutlook(wetMorning, now, ZONE)
      for (const left of upcomingHours(wetMorning.hours, now)) expect(outlook.probability).toBeGreaterThanOrEqual(left.precipProb!)
    }
  })

  it('shows an amount and a rain icon together or not at all, and agrees with the sentence', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const now = at(hour, 40)
      const outlook = dayOutlook(wetMorning, now, ZONE)
      const ahead = upcomingHours(wetMorning.hours, now)
      expect(outlook.amount != null).toBe(ahead.some(isWetHour))
      expect(outlook.weatherCode! >= 51).toBe(outlook.amount != null)
      const sentence = rainOutlook({ steps: hourlyRainSteps(wetMorning.hours), currentRain: { state: 'not-raining' }, now })
      if (sentence?.wet) expect(outlook.amount).not.toBeNull()
    }
  })

  it('does not tie rain that lasts most of the day to one part of it', () => {
    const wet = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [index + 6, { precipMm: 1, precipProb: 90 }]))
    expect(dayOutlook(day(wet), at(-2), ZONE).rainPart).toBeNull()
  })
})

describe('dayRainTotal', () => {
  it('separates the rain that is already over', () => {
    const rain = dayRainTotal(wetMorning, at(22, 28))!
    expect(rain.total).toBeCloseTo(5.44)
    expect(rain.past).toBeCloseTo(5.4)
    expect(dayRainTotal(wetMorning, at(-2))!.past).toBe(0)
    expect(dayRainTotal(undefined, at(0))).toBeNull()
  })
})
