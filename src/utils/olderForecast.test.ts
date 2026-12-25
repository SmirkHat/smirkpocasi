import { describe, expect, it } from 'vitest'
import type { ForecastDay } from './hourlyForecast'
import { withClientMeta } from './homeBundles'
import { momentOf, temperatureAt, withTemperatureAt } from './olderForecast'

const HOUR = 60 * 60 * 1000
const START = Date.parse('2026-12-25T10:00:00Z')
const hours = (values: (number | null)[]) => values.map((temperature, index) => ({ time: new Date(START + index * HOUR), temperature }))

describe('the temperature an hourly forecast holds for a moment', () => {
  it('lies between the two full hours around it', () => {
    expect(temperatureAt(hours([4, 6, 5]), START)).toBe(4)
    expect(temperatureAt(hours([4, 6, 5]), START + HOUR / 4)).toBe(4.5)
    expect(temperatureAt(hours([4, 6, 5]), START + 1.5 * HOUR)).toBe(5.5)
    expect(temperatureAt(hours([0, -2]), START + HOUR / 2)).toBe(-1)
  })

  it('is unknown outside the forecast and where an hour is missing', () => {
    expect(temperatureAt(hours([4, 6]), START - 1)).toBeNull()
    expect(temperatureAt(hours([4, 6]), START + HOUR)).toBeNull()
    expect(temperatureAt(hours([4, null, 5]), START + HOUR / 2)).toBeNull()
    expect(temperatureAt(hours([4, null, 5]).filter((hour) => hour.temperature !== null), START + HOUR / 2)).toBeNull()
    expect(temperatureAt([], START)).toBeNull()
  })
})

describe('the moment an older bundle is shown at', () => {
  it.each([0, -HOUR, 5 * HOUR])('does not depend on a device clock that is off by %i ms', (skew) => {
    const headers = new Headers({ Date: new Date(START).toUTCString() })
    const bundle = withClientMeta({ updatedAt: new Date(START).toISOString() }, headers, START + skew)
    expect(momentOf(bundle, START + skew + 2 * HOUR)).toBe(START + 2 * HOUR)
  })
})

it('puts the number of the hero into the hour in progress and leaves the others alone', () => {
  const day = (key: string, from: number) => ({ key, hours: hours([1, 2, 3]).map((hour) => ({ ...hour, time: new Date(hour.time.getTime() + from) })) })
  const days = [day('a', 0), day('b', 3 * HOUR)] as unknown as ForecastDay[]
  const changed = withTemperatureAt(days, START + 1.2 * HOUR, 9)
  expect(changed.flatMap(({ hours: list }) => list.map((hour) => hour.temperature))).toEqual([1, 9, 3, 1, 2, 3])
  expect(changed[1]).toBe(days[1])
})
