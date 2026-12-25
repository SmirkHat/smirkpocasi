import { describe, expect, it } from 'vitest'
import type { ForecastDay } from './hourlyForecast'
import { temperatureChange } from './temperatureChange'

const timeZone = 'Europe/Prague'
const morning = Date.parse('2026-05-11T06:20:00Z')
const evening = Date.parse('2026-05-11T17:20:00Z')

/** Hours of a day by the clock of Prague; `tempMax` lies above the warmest of them, as on the page. */
function forecastDay(index: number, tempMax: number | null, temperatureAt: (hour: number) => number | null): ForecastDay {
  const key = `2026-05-${11 + index}`
  const midnight = Date.parse(`${key}T00:00:00+02:00`)
  const hours = Array.from({ length: 24 }, (_, hour) => ({ dayKey: key, time: new Date(midnight + hour * 3_600_000), temperature: temperatureAt(hour) }))
  return { key, tempMax, tempMin: 0, hours } as ForecastDay
}

/** Days that are warmest at two in the afternoon. */
const days = (...maxima: Array<number | null>) =>
  maxima.map((tempMax, index) => forecastDay(index, tempMax, (hour) => tempMax && tempMax - 0.5 - Math.abs(hour - 14)))
/** A front came in the evening before: warmest at midnight, at most `noon` during the day. */
const afterFront = (index: number, midnight: number, noon: number) => forecastDay(index, midnight + 0.5, (hour) => (hour < 6 ? midnight - hour : noon - Math.abs(hour - 14) / 2))
const pastDay = (tempMin: number, tempMax: number, date = '2026-05-10', daytimeMax = tempMax) => ({ date, tempMin, tempMax, daytimeMax })

describe('temperatureChange', () => {
  it('compares today with yesterday until the afternoon, then tomorrow with today', () => {
    // Hours from 9 to 20 °C make a day of 9 to 21 °C, because the real extremes fall between full hours.
    const yesterday = pastDay(9, 20)
    expect(temperatureChange({ days: days(14, 20), yesterday, now: morning, timeZone })).toBe('Dnes bude přes den o 7° chladněji než včera.')
    expect(temperatureChange({ days: days(14, 20), yesterday, now: evening, timeZone })).toBe('Zítra bude přes den o 6° tepleji než dnes.')
  })

  it('says nothing about yesterday from a saved answer that does not know its daytime', () => {
    const { daytimeMax: _, ...yesterday } = pastDay(9, 20)
    expect(temperatureChange({ days: days(14, 20), yesterday, now: morning, timeZone })).toBeNull()
  })

  it('leaves tomorrow for the afternoon when today is like yesterday', () => {
    const forecast = { days: days(20, 13), yesterday: pastDay(10, 19), timeZone }
    expect(temperatureChange({ ...forecast, now: Date.parse('2026-05-11T11:59:00Z') })).toBeNull()
    expect(temperatureChange({ ...forecast, now: Date.parse('2026-05-11T12:00:00Z') })).toBe('Zítra bude přes den o 7° chladněji než dnes.')
  })

  it('says the difference a visitor can count from the whole degrees in the list', () => {
    expect(temperatureChange({ days: days(8.4, 2.6), now: evening, timeZone })).toBe('Zítra bude přes den o 5° chladněji než dnes.')
    expect(temperatureChange({ days: days(-4.4, 0.6), now: evening, timeZone })).toBe('Zítra bude přes den o 5° tepleji než dnes.')
  })

  it('compares the hours people are out, not the warm air a front left at midnight', () => {
    const yesterday = pastDay(6, 10)
    expect(temperatureChange({ days: [afterFront(0, 10, 1), ...days(1).slice(1)], yesterday, now: morning, timeZone })).toBe('Dnes bude přes den o 9° chladněji než včera.')
    expect(temperatureChange({ days: [...days(10), afterFront(1, 9, 2)], now: evening, timeZone })).toBe('Zítra bude přes den o 8° chladněji než dnes.')
    // Yesterday was the day after a front: at most 1 °C while people were out.
    expect(temperatureChange({ days: days(9), yesterday: pastDay(-2, 10, '2026-05-10', 1), now: morning, timeZone })).toBe('Dnes bude přes den o 8° tepleji než včera.')
  })

  it('does not call the day before yesterday yesterday when midnight has passed since the answer', () => {
    expect(temperatureChange({ days: days(14, 14), yesterday: pastDay(9, 20, '2026-05-09'), now: morning, timeZone })).toBeNull()
  })

  it('is silent on ordinary days and without data', () => {
    expect(temperatureChange({ days: days(14, 18.4), yesterday: pastDay(8, 17), now: morning, timeZone })).toBeNull()
    expect(temperatureChange({ days: days(14, null), now: evening, timeZone })).toBeNull()
    expect(temperatureChange({ days: days(14), yesterday: null, now: morning, timeZone })).toBeNull()
    expect(temperatureChange({ days: [], now: morning, timeZone })).toBeNull()
  })
})
