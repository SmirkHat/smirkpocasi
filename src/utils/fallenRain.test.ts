import { describe, expect, it } from 'vitest'
import { dayRainTotal } from './dayOutlook'
import { applyFallenRain, fallenInLastHours, fallenText, type FallenRain } from './fallenRain'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { applyNowcast } from './nowcastDays'

const HOUR = 3_600_000
const MIDNIGHT = Date.parse('2026-12-24T00:00:00+01:00')
const at = (hour: number, minute = 0) => MIDNIGHT + hour * HOUR + minute * 60_000

/** Every hour of the day expects 0.5 mm. */
function day(index = 0): ForecastDay {
  const hours = Array.from({ length: 24 }, (_, hour): HourlyPoint => ({
    key: `${index}-${hour}`,
    dayKey: String(index),
    time: new Date(at(index * 24 + hour)),
    temperature: 5,
    precipMm: 0.5,
    precipProb: 80,
    weatherCode: 61,
    windSpeed: null,
    windDirection: null,
    sources: [],
    calculations: () => ({ precipMm: { method: 'weighted-mean', result: 0.5, inputs: [] } }) as never,
  }))
  return { key: String(index), date: new Date(at(index * 24 + 12)), tempMin: 5, tempMax: 5, precipSum: 12, weatherCode: 61, hours }
}

const fell = (untilHour: number, mm: (hour: number) => number | null): FallenRain => ({
  until: new Date(at(untilHour)).toISOString(),
  hourlyMm: Array.from({ length: 24 }, (_, index) => mm(untilHour - 24 + index)),
})

describe('applyFallenRain', () => {
  it('counts every hour of today once: measured before the last sum, expected after it', () => {
    // 14:25. The sum of 13:00 is out, the one of 14:00 is not.
    const now = at(14, 25)
    const [today, tomorrow] = applyFallenRain([day(), day(1)], fell(13, (hour) => (hour === 6 ? 4.6 : 0)))
    expect(today.hours.map((hour) => hour.precipMm)).toEqual([...Array(6).fill(0), 4.6, ...Array(6).fill(0), ...Array(11).fill(0.5)])
    const rain = dayRainTotal(today, now)!
    expect(rain.total).toBeCloseTo(4.6 + 11 * 0.5)
    expect(rain.measured).toEqual({ mm: 4.6, until: at(13), mayBeSnow: false })
    expect(tomorrow.precipSum).toBe(12)
    expect(dayRainTotal(tomorrow, now)!.measured).toBeNull()
    expect(today.hours[6].calculations().precipMm).toMatchObject({ result: 4.6, isMeasured: true })
    expect(today.hours[13].isMeasured).toBeUndefined()
  })

  it('keeps the part of the hour in progress that the nowcast has counted as past', () => {
    const now = at(14, 25)
    const step = (minute: number) => ({ time: new Date(at(14, minute)), minutes: 10, mm: 0.2, probability: 90 })
    const { days } = applyNowcast([day()], [20, 30, 40, 50].map(step), now)
    const before = dayRainTotal(days[0], now)!
    const after = dayRainTotal(applyFallenRain(days, fell(13, () => 0))[0], now)!
    expect(after.total).toBeCloseTo(before.total - 13 * 0.5)
  })

  it('takes only the hours after midnight for today', () => {
    const rain = dayRainTotal(applyFallenRain([day()], fell(2, (hour) => (hour < 0 ? 3 : 1)))[0], at(2, 30))!
    expect(rain.measured?.mm).toBe(2)
    // Before the first sum of the day there is nothing to replace.
    const untouched = [day()]
    expect(applyFallenRain(untouched, fell(0, () => 3))[0]).toBe(untouched[0])
  })

  it('leaves the forecast alone when an hour of the day has no sum', () => {
    const days = [day()]
    expect(applyFallenRain(days, fell(13, (hour) => (hour === 6 ? null : 0)))[0]).toBe(days[0])
    expect(applyFallenRain(days, null)).toBe(days)
    // A gap yesterday does not matter for today.
    expect(applyFallenRain(days, fell(13, (hour) => (hour < 0 ? null : 0)))[0].precipSum).toBeCloseTo(5.5)
  })

  it('says when the water may have been snow', () => {
    const cold = day()
    cold.hours = cold.hours.map((hour) => ({ ...hour, temperature: -1 }))
    const measured = (mm: number) => dayRainTotal(applyFallenRain([cold], fell(13, () => mm))[0], at(14))!.measured
    expect(measured(1)?.mayBeSnow).toBe(true)
    expect(measured(0)?.mayBeSnow).toBe(false)
  })
})

it('has a sum of the last 24 hours only when no hour is missing', () => {
  const now = at(14, 25)
  expect(fallenInLastHours(fell(13, (hour) => (hour === 6 ? 4.6 : 0.14)), now)!.mm).toBeCloseTo(4.6 + 23 * 0.14)
  expect(fallenInLastHours(fell(13, (hour) => (hour === 6 ? null : 0)), now)).toBeNull()
  expect(fallenInLastHours(null, now)).toBeNull()
  expect(fallenInLastHours(fell(9, () => 0), now)).toBeNull()
})

it('never claims that it stayed dry', () => {
  const text = (mm: number) => fallenText({ mm, until: at(9) }, 'Europe/Prague')
  expect(text(0)).toBe('do 9:00 téměř bez srážek')
  expect(text(0.14)).toBe('asi 0,1 mm spadlo do 9:00')
})
