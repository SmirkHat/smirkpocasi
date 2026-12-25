import { describe, expect, it } from 'vitest'
import { againstNormal, exceptionalMaximum } from './againstNormal'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'

/** Praha-Ruzyně, 1991-2020. */
const RUZYNE = [1.8, 3.7, 8.4, 14.5, 18.9, 22.2, 24.5, 24.4, 19.1, 12.9, 6.5, 2.7]

const timeZone = 'Europe/Prague'

/** Hours by the clock of Prague in its winter time, `tempMax` as warm as the warmest of them. */
function dayOf(key: string, temperatureAt: (hour: number) => number | null): ForecastDay {
  const midnight = Date.parse(`${key}T00:00:00+01:00`)
  const hours = Array.from({ length: 24 }, (_, hour) => ({ dayKey: key, time: new Date(midnight + hour * 3_600_000), temperature: temperatureAt(hour), precipMm: 0 }))
  const known = hours.flatMap(({ temperature }) => temperature ?? [])
  return { key, tempMax: known.length ? Math.max(...known) : null, tempMin: known.length ? Math.min(...known) : null, hours: hours as HourlyPoint[] } as ForecastDay
}
/** Warmest at 14:00. */
const forecastDay = (key: string, tempMax: number | null) => dayOf(key, (hour) => tempMax && tempMax - Math.abs(hour - 14))
/** The warm air of a front ends in the night: warmest at midnight, at most `noon` while people are out. */
const afterFront = (key: string, midnight: number, noon: number) => dayOf(key, (hour) => (hour < 6 ? midnight - hour : noon - Math.abs(hour - 14) / 2))

function sentence(key: string, tempMax: number | null, clock = '08:00', normals: number[] | null = RUZYNE) {
  return againstNormal({ day: forecastDay(key, tempMax), normalMaxima: normals, now: Date.parse(`${key}T${clock}:00+01:00`), timeZone })
}

describe('againstNormal', () => {
  it('says how far the maximum is from what the season usually brings', () => {
    expect(sentence('2026-12-25', 7.2)).toBe('Nejvýš 7 °C, o 5 °C víc než obvykle koncem prosince.')
    expect(sentence('2026-07-15', 17.4)).toBe('Nejvýš 17 °C, o 7 °C méně než obvykle v polovině července.')
    expect(sentence('2027-01-05', -6.6)).toBe('Nejvýš −7 °C, o 9 °C méně než obvykle začátkem ledna.')
  })

  it('follows the season inside a month', () => {
    // The normal climbs from 11.5 °C at the start of April to 16.6 °C at its end.
    expect(sentence('2026-04-01', 15)).toBe('Nejvýš 15 °C, o 3 °C víc než obvykle začátkem dubna.')
    expect(sentence('2026-04-15', 15)).toBeNull()
    expect(sentence('2026-04-15', 13)).toBeNull()
    expect(sentence('2026-04-30', 13)).toBe('Nejvýš 13 °C, o 4 °C méně než obvykle koncem dubna.')
  })

  it('is silent when the day is ordinary, its maximum is over or nothing is known', () => {
    expect(sentence('2026-12-25', 4.4)).toBeNull()
    expect(sentence('2026-12-25', 7.2, '17:00')).toBeNull()
    expect(sentence('2026-12-25', null)).toBeNull()
    expect(sentence('2026-12-25', 7.2, '08:00', null)).toBeNull()
  })
})

describe('a day that is warmest at midnight', () => {
  const now = Date.parse('2026-12-25T08:00:00+01:00')
  const normalMaxima = RUZYNE

  it('is compared by its daytime, and the sentence says so next to the higher number in the list', () => {
    expect(againstNormal({ day: afterFront('2026-12-26', 15, 7), normalMaxima, now, timeZone })).toBe('Přes den nejvýš 7 °C, o 5 °C víc než obvykle koncem prosince.')
    expect(againstNormal({ day: afterFront('2026-12-26', 15, 3), normalMaxima, now, timeZone })).toBeNull()
  })

  it('does not make a warm day of a warm night', () => {
    expect(exceptionalMaximum({ days: [afterFront('2026-12-25', 15, 5), forecastDay('2026-12-26', 4)], normalMaxima, now, timeZone })).toBeNull()
    expect(exceptionalMaximum({ days: [forecastDay('2026-12-25', 5), afterFront('2026-12-26', 15, 5)], normalMaxima, now: now + 9 * 3_600_000, timeZone })).toBeNull()
  })

  it('looks at tomorrow once daytime is over, though the evening gets warmer still', () => {
    const warmEvening = dayOf('2026-12-25', (hour) => (hour < 20 ? 3 : 13))
    expect(exceptionalMaximum({ days: [warmEvening, forecastDay('2026-12-26', 14)], normalMaxima, now: now + 13 * 3_600_000, timeZone })?.text).toBe('Zítra až 14 °C, obvykle bývá 2 °C.')
  })
})

describe('exceptionalMaximum', () => {
  const line = (today: number, tomorrow: number, clock: string, normalMaxima: number[] | null = RUZYNE) =>
    exceptionalMaximum({
      days: [forecastDay('2026-12-25', today), forecastDay('2026-12-26', tomorrow)],
      normalMaxima,
      now: Date.parse(`2026-12-25T${clock}:00+01:00`),
      timeZone,
    })?.text ?? null

  it('names the day people will talk about', () => {
    expect(line(13.6, 5, '08:00')).toBe('Dnes až 14 °C, obvykle bývá 2 °C.')
    expect(line(-8.2, 5, '08:00')).toBe('Dnes jen −8 °C, obvykle bývá 2 °C.')
  })

  it('turns to tomorrow once the warmest hour is over', () => {
    expect(line(13.6, 12, '17:00')).toBe('Zítra až 12 °C, obvykle bývá 2 °C.')
    expect(line(13.6, 5, '17:00')).toBeNull()
  })

  it('is silent on the other nine days in ten', () => {
    expect(line(9, 14, '08:00')).toBeNull()
    expect(line(13.6, 14, '08:00', null)).toBeNull()
  })
})
