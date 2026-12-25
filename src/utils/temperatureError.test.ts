import { describe, expect, it } from 'vitest'
import { compactHomeBundle, decodeForecast, mergeBundleForecast } from './compactHome'
import { dayOutlook } from './dayOutlook'

const HOUR = 3_600_000
const START = Date.parse('2026-05-10T22:00:00Z')
const TIME_ZONE = 'Europe/Prague'
const IDS = ['icon_seamless', 'ecmwf_ifs', 'ecmwf_aifs', 'gfs', 'gem']

/** `maximum` gives the warmest hour of a day in one model; all other hours have 5 °C. */
function bundle(maximum: (model: number, day: number) => number | null, ids = IDS) {
  const hours = Array.from({ length: 7 * 24 }, (_, hour) => hour)
  const hourly = (model: number) => ({
    utc_offset_seconds: 7200,
    time: hours.map((hour) => new Date(START + (hour + 2) * HOUR).toISOString().slice(0, 16)),
    temperature_2m: hours.map((hour) => (hour % 24 === 14 ? maximum(model, Math.floor(hour / 24)) : 5)),
  })
  return {
    weather: { timezone: TIME_ZONE, utc_offset_seconds: 7200, hourly: hourly(0), daily: {} },
    consensus: {
      consensus: {},
      updatedAt: '2026-05-11T06:00:00Z',
      forecastSeries: ids.map((id, model) => ({ id, name: id, weight: 2, kind: 'openmeteo', data: hourly(model) })),
    },
  }
}

const errors = (full: ReturnType<typeof bundle>) => mergeBundleForecast(full).days.map((day) => day.tempMaxError)

describe('how far off the maximum may be', () => {
  it('grows with the distance even when all models agree', () => {
    const [today, tomorrow, , , , , last] = errors(bundle(() => 20))
    expect(today).toBeCloseTo(0.5)
    expect(tomorrow).toBeCloseTo(0.75)
    expect(last).toBeCloseTo(2)
  })

  it('grows with the disagreement of that day', () => {
    const [, tomorrow, nextDay] = errors(bundle((model, day) => (day === 2 ? 14 + model * 3 : 20)))
    expect(tomorrow).toBeCloseTo(0.75)
    expect(nextDay).toBeGreaterThan(3.5)
  })

  it('ignores sources that only repeat others', () => {
    const quarrel = bundle((model) => (model < 5 ? 20 : 35), [...IDS, 'gefs025_mean', 'icon_d2'])
    expect(errors(quarrel)[3]).toBeCloseTo(1.25)
  })

  it('lets AICON speak in the mix that has it in place of GEM', () => {
    const ids = [...IDS.filter((id) => id !== 'gem'), 'aicon']
    expect(errors(bundle((model) => 20 + (model === 4 ? 5 : 0), ids))[3]).toBeGreaterThan(2)
    // On the last days ARPEGE is over, and one more model may fail before the range disappears.
    expect(errors(bundle((model, day) => (day === 6 && model === 0 ? null : 20), ids))[6]).toBeCloseTo(2)
  })

  it('is unknown where fewer than four models reach', () => {
    expect(errors(bundle((model, day) => (day === 6 && model > 1 ? null : 20)))[6]).toBeNull()
    expect(errors(bundle(() => 20, IDS.slice(0, 3))).every((error) => error === null)).toBe(true)
  })

  it('reaches the week list the same way from both answers, and only when it matters', () => {
    const full = bundle((model, day) => (day === 4 ? 14 + model * 3 : 20))
    const now = Date.parse('2026-05-11T06:00:00Z')
    for (const days of [mergeBundleForecast(full).days, decodeForecast(compactHomeBundle(full).forecast)]) {
      expect(days.map((day) => dayOutlook(day, now, TIME_ZONE).tempMaxError)).toEqual([null, null, null, null, 5, null, null])
    }
  })

  it('takes 4 °C to be shown, on every day alike', () => {
    const { days } = mergeBundleForecast(bundle(() => 20))
    const now = Date.parse('2026-05-11T06:00:00Z')
    const shown = (tempMaxError: number) => days.map((day) => dayOutlook({ ...day, tempMaxError }, now, TIME_ZONE).tempMaxError)
    expect(shown(3.4)).toEqual([null, null, null, null, null, null, null])
    expect(shown(3.5)).toEqual([null, 4, 4, 4, 4, 4, 4])
  })
})
