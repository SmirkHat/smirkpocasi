import { describe, expect, it } from 'vitest'
import { sunElevation, sunriseAndSunset } from './sunElevation'

describe('height of the sun', () => {
  // At noon of a solstice it is 90° − latitude ± 23.44°. Noon in Praha comes at 12:02 in June and 12:01 in December (CET).
  it('matches the solstices in Praha', () => {
    expect(sunElevation(Date.parse('2026-06-21T11:04:00Z'), 50.09, 14.42)).toBeCloseTo(63.35, 0)
    expect(sunElevation(Date.parse('2026-12-21T11:00:00Z'), 50.09, 14.42)).toBeCloseTo(16.47, 0)
  })

  it('is near the horizon at sunrise and sunset', () => {
    // 7:59 and 16:03 on 24 December, from the recorded answer for Praha.
    for (const time of ['2026-12-24T06:59:00Z', '2026-12-24T15:03:00Z']) expect(Math.abs(sunElevation(Date.parse(time), 50.08, 14.44) + 0.8)).toBeLessThan(0.7)
  })

  it('gives sunrise and sunset to the minute', () => {
    const clock = (time: number) => new Date(time).toISOString().slice(11, 16)
    const praha = (day: string) => sunriseAndSunset(Date.parse(`${day}T11:00:00Z`), 50.0755, 14.4378)
    // Recorded from Open-Meteo: 8:00 and 16:04 in winter time.
    expect(clock(praha('2026-12-25').sunrise)).toBe('07:00')
    expect(clock(praha('2026-12-25').sunset)).toBe('15:04')
    // 16 hours and 22 minutes of the longest day.
    const { sunrise, sunset } = praha('2026-06-21')
    expect((sunset - sunrise) / 60_000).toBeGreaterThan(16 * 60 + 20)
    expect((sunset - sunrise) / 60_000).toBeLessThan(16 * 60 + 24)
  })

  it('knows the other side of the world', () => {
    expect(sunElevation(Date.parse('2026-12-24T12:00:00Z'), -33.87, 151.2)).toBeLessThan(-20)
    expect(sunElevation(Date.parse('2026-12-24T02:00:00Z'), -33.87, 151.2)).toBeGreaterThan(70)
  })
})
