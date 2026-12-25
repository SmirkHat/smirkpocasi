import { describe, expect, it } from 'vitest'
import { heightForecast } from './riverForecast'

const ISSUED = Date.parse('2026-12-24T06:00:00Z')
const HOUR = 60 * 60 * 1000
const at = (hours: number) => new Date(ISSUED + hours * HOUR).toISOString()
const hourly = (values: number[]) => values.map((value, hour) => ({ dt: at(hour), value }))
const LIMITS = { dry: 59, spa1: 290 }

// Ostrava on the Ostravice, as ČHMÚ issued it on 24 December 2026. That night the river stood at 151 cm.
const OSTRAVA = hourly([
  121, 120, 120, 120, 119, 119, 119, 119, 119, 120, 120, 120, 121, 122, 122, 123, 124, 124, 125, 125, 126, 126, 127, 127, 127, 128,
  128, 128, 129, 129, 130, 130, 131, 132, 132, 133, 133, 134, 134, 135, 135, 135, 135, 135, 135, 135, 135, 134, 134, 133, 133, 132,
  132, 131, 131, 130, 129, 129, 128, 128, 127, 126, 126, 125, 125, 124,
])
const measured = (height: number, hours: number) => ({ height, time: at(hours) })

describe('heightForecast', () => {
  it('gives the issue time, the highest level still ahead with its time, and a point every three hours', () => {
    const forecast = heightForecast(OSTRAVA, measured(127, 20), LIMITS, ISSUED + 20.5 * HOUR)!
    expect(forecast.issuedAt).toBe(at(0))
    expect(forecast.peak).toEqual({ t: at(39), v: 135 })
    expect(forecast.points[0]).toEqual({ t: at(21), v: 126 })
    expect(forecast.points.at(-1)).toEqual({ t: at(65), v: 124 })
    expect(forecast.points).toContainEqual(forecast.peak)
    expect(forecast.points.length).toBeLessThanOrEqual(17)
  })

  it('is withheld when the river already stands above the rise it still expects', () => {
    expect(heightForecast(OSTRAVA, measured(151, 20.7), LIMITS, ISSUED + 21 * HOUR)).toBeNull()
  })

  it('stays when the river is only a little above that rise', () => {
    // Bakov nad Jizerou, 25 December 2026: forecast 321 cm now and 330 cm at noon, measured 332 cm on the way down from 347 cm.
    const bakov = hourly([321, 321, 321, 321, 322, 323, 324, 327, 329, 330, 330, 329, 327, 325, 323, 321])
    expect(heightForecast(bakov, measured(332, 0), { dry: 124, spa1: 480 }, ISSUED)?.peak).toEqual({ t: at(9), v: 330 })
  })

  it('is withheld when the river has left it by more than 15 % of the way to the first level, either way', () => {
    const steady = hourly(Array(66).fill(120))
    const holdsAt = (height: number) => heightForecast(steady, measured(height, 10), LIMITS, ISSUED + 10 * HOUR) !== null
    expect([84, 86, 120, 154, 156].map(holdsAt)).toEqual([false, true, true, true, false])
  })

  it('measures the drift against the range of the gauge', () => {
    const steady = hourly(Array(66).fill(40))
    const now = ISSUED + 10 * HOUR
    expect(heightForecast(steady, measured(50, 10), { dry: 23, spa1: 65 }, now)).toBeNull()
    expect(heightForecast(steady, measured(50, 10), { dry: 23, spa1: 300 }, now)).not.toBeNull()
  })

  it('stays for a falling river that stands a little above it', () => {
    const falling = hourly(Array.from({ length: 66 }, (_, hour) => 200 - hour))
    expect(heightForecast(falling, measured(195, 10), LIMITS, ISSUED + 10 * HOUR)?.peak).toEqual({ t: at(11), v: 189 })
  })

  it('ends with its own validity', () => {
    expect(heightForecast(OSTRAVA, measured(125, 64), LIMITS, ISSUED + 64 * HOUR)).not.toBeNull()
    expect(heightForecast(OSTRAVA, measured(124, 65), LIMITS, ISSUED + 65 * HOUR)).toBeNull()
  })

  it('is not judged without a reading or without a flood limit', () => {
    const now = ISSUED + 20 * HOUR
    expect(heightForecast(OSTRAVA, { height: null, time: at(20) }, LIMITS, now)).toBeNull()
    expect(heightForecast(OSTRAVA, measured(126, 20), { dry: 59, spa1: null }, now)).toBeNull()
    expect(heightForecast([], measured(126, 20), LIMITS, now)).toBeNull()
  })
})
