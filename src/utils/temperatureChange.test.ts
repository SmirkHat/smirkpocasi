import { describe, expect, it } from 'vitest'
import type { ForecastDay } from './hourlyForecast'
import { temperatureChange } from './temperatureChange'

const timeZone = 'Europe/Prague'
const morning = Date.parse('2026-05-11T06:20:00Z')
const evening = Date.parse('2026-05-11T17:20:00Z')
const days = (...maxima: Array<number | null>) => maxima.map((tempMax, index) => ({ key: `2026-05-${11 + index}`, tempMax })) as ForecastDay[]
const pastDay = (tempMin: number, tempMax: number, date = '2026-05-10') => ({ date, tempMin, tempMax })

describe('temperatureChange', () => {
  it('compares today with yesterday until the afternoon, then tomorrow with today', () => {
    // Hours from 9 to 20 °C make a day of 9 to 21 °C, because the real extremes fall between full hours.
    const yesterday = pastDay(9, 20)
    expect(temperatureChange({ days: days(14, 20), yesterday, now: morning, timeZone })).toBe('Dnes bude přes den o 7° chladněji než včera.')
    expect(temperatureChange({ days: days(14, 20), yesterday, now: evening, timeZone })).toBe('Zítra bude přes den o 6° tepleji než dnes.')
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
