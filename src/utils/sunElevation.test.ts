import { describe, expect, it } from 'vitest'
import { sunElevation } from './sunElevation'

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

  it('knows the other side of the world', () => {
    expect(sunElevation(Date.parse('2026-12-24T12:00:00Z'), -33.87, 151.2)).toBeLessThan(-20)
    expect(sunElevation(Date.parse('2026-12-24T02:00:00Z'), -33.87, 151.2)).toBeGreaterThan(70)
  })
})
