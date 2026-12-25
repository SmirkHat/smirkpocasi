import { describe, expect, it } from 'vitest'
import { dayOutlook, dayRainTotal, temperatureRange } from './dayOutlook'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { rainOutlook, hourlyRainSteps, upcomingHours } from './rainOutlook'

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
      tempMaxError: null,
      probability: 18,
      amount: null,
      weatherCode: 3,
      briefRainCode: null,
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

  it('never shows a rain icon without an amount, and agrees with the sentence', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const now = at(hour, 40)
      const outlook = dayOutlook(wetMorning, now, ZONE)
      expect(outlook.weatherCode).toBe(hour < 7 ? 63 : hour < 8 ? 61 : 3)
      if (outlook.weatherCode! >= 51) expect(outlook.amount).toBeGreaterThanOrEqual(1)
      const sentence = rainOutlook({ steps: hourlyRainSteps(wetMorning.hours), currentRain: { state: 'not-raining' }, now })
      if (sentence?.wet) expect(outlook.amount).not.toBeNull()
    }
  })

  it('does not tie rain that lasts most of the day to one part of it', () => {
    const wet = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [index + 6, { precipMm: 1, precipProb: 90 }]))
    expect(dayOutlook(day(wet), at(-2), ZONE).rainPart).toBeNull()
  })
})

describe('the icon, the words and the amount of a day', () => {
  /** `hours` from the first one on, everything else dry and overcast. */
  function rainyFrom(first: number, hours: Array<[precipMm: number, precipProb: number, weatherCode: number]>, temperature = 5) {
    const dry = Object.fromEntries(Array.from({ length: 24 }, (_, hour) => [hour, { precipMm: 0, temperature }]))
    return day({ ...dry, ...Object.fromEntries(hours.map(([precipMm, precipProb, weatherCode], index) => [first + index, { precipMm, precipProb, weatherCode, temperature }])) })
  }
  const whole = (forecast: ForecastDay) => dayOutlook(forecast, at(-2), ZONE)

  // The first three are what the merged forecast said on 25 December 2026.
  it('shows 1.7 mm for Praha although hardly any hour is likely to be wet', () => {
    const praha = rainyFrom(13, [[0.24, 8, 71], [0.24, 8, 71], [0.24, 9, 71], [0.3, 9, 51], [0.3, 9, 51], [0.3, 10, 51], [0, 10, 3], [0, 10, 3], [0, 10, 3], [0, 10, 3], [0.1, 10, 3]])
    const outlook = whole(praha)
    // At 5 °C it is drizzle rather than snow, and more of the water falls as drizzle.
    expect(outlook).toMatchObject({ weatherCode: 51, briefRainCode: null, rainPart: 'odpoledne', probability: 10 })
    expect(outlook.amount).toBeCloseTo(1.72)
  })

  it('shows 2 mm for London with a chance that never reaches 15 %', () => {
    const london = rainyFrom(15, [[0.17, 13, 3], [0.17, 13, 3], [0.17, 13, 3], [0.26, 13, 51], [0.26, 13, 51], [0.26, 14, 51], [0.24, 14, 51], [0.24, 14, 51], [0.24, 14, 51]])
    const outlook = whole(london)
    expect(outlook).toMatchObject({ weatherCode: 51, rainPart: 'večer', probability: 14 })
    expect(outlook.amount).toBeCloseTo(2.01)
  })

  it('keeps Sněžka overcast for one wet hour, names it and shows its 0.6 mm', () => {
    const snezka = rainyFrom(4, [[0.14, 12, 3], [0.15, 14, 3], [0.33, 17, 51]], 1)
    const outlook = whole(snezka)
    expect(outlook).toMatchObject({ weatherCode: 3, briefRainCode: 51, rainPart: 'ráno', probability: 17 })
    expect(outlook.amount).toBeCloseTo(0.62)
  })

  it('leaves the icon dry after a wet night and says when it rained', () => {
    const night = rainyFrom(1, [[1, 80, 61], [3, 90, 63], [1, 70, 61]])
    expect(whole(night)).toMatchObject({ weatherCode: 3, briefRainCode: 63, rainPart: 'v noci', amount: 5 })
    // Once that is over, nothing about it is left in the row.
    expect(dayOutlook(night, at(8), ZONE)).toMatchObject({ weatherCode: 3, briefRainCode: null, rainPart: null, amount: null })
  })

  it('has a word for 3 mm at night although no hour of it is likely', () => {
    // České Budějovice, the forecast for 31 December 2026: "Zataženo" stood next to 3 mm.
    const night = rainyFrom(0, [[0.8, 14, 61], [1.2, 14, 61], [0.8, 13, 61], [0.2, 12, 51]])
    expect(whole(night)).toMatchObject({ weatherCode: 3, briefRainCode: 61, rainPart: 'v noci', amount: 3 })
    const trace = rainyFrom(0, [[0.3, 14, 51], [0.3, 14, 51]])
    expect(whole(trace)).toMatchObject({ weatherCode: 3, briefRainCode: null, rainPart: null, amount: 0.6 })
  })

  it('judges a day that has begun by the hours still ahead', () => {
    const evening = rainyFrom(8, [[3, 90, 61], [0, 5, 3], [0, 5, 3], [0, 5, 3], [0, 5, 3], [0, 5, 3], [0, 5, 3], [0, 5, 3], [0, 5, 3], [0, 5, 3], [0.4, 40, 61]])
    expect(dayOutlook(evening, at(7), ZONE).weatherCode).toBe(63)
    expect(dayOutlook(evening, at(12), ZONE)).toMatchObject({ weatherCode: 3, briefRainCode: 61, rainPart: 'večer', amount: 0.4 })
  })

  it('names a wet day after what most of the water falls as', () => {
    // České Budějovice on 25 December 2026: most of 11 mm as rain before dawn, then drizzle.
    const day = rainyFrom(0, [...Array(6).fill([1.27, 90, 61]), ...Array(3).fill([0.4, 60, 51]), ...Array(2).fill([0.45, 60, 53])])
    expect(whole(day).weatherCode).toBe(61)
    expect(dayOutlook(day, at(8), ZONE).weatherCode).toBe(53)
  })

  it('draws snow in a frost, whatever code the models send', () => {
    expect(whole(rainyFrom(10, [[1, 60, 51], [1, 60, 51]], -3)).weatherCode).toBe(73)
  })

  it('never hides millimetres that the opened day shows', () => {
    const drizzle = rainyFrom(6, Array.from({ length: 7 }, () => [0.1, 40, 3]))
    expect(whole(drizzle)).toMatchObject({ weatherCode: 3, briefRainCode: null, rainPart: null })
    expect(whole(drizzle).amount).toBeCloseTo(dayRainTotal(drizzle, at(-2))!.total)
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
