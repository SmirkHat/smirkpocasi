import { describe, expect, it } from 'vitest'
import { normalizeOpenMeteo } from '../api/normalizers/openmeteo'
import { slimOpenMeteoHourly } from '../utils/forecastSeries'
import { openMeteoFields } from './fetchProvidersServer'

const NOW = Date.parse('2026-12-24T21:37:00Z')
const HOURS = Array.from({ length: 24 }, (_, hour) => `2026-12-24T${String(hour).padStart(2, '0')}:00`)

/** An answer with a different number in every field and hour, so a missing field cannot go unnoticed. */
function answer({ current, hourly }: { current?: string; hourly: string }) {
  const value = (field: string, hour: number) => 900 + field.length + hour / 10
  return {
    utc_offset_seconds: 3600,
    ...(current && {
      current: { time: '2026-12-24T22:30', interval: 900, ...Object.fromEntries(current.split(',').map((field) => [field, value(field, 0)])) },
    }),
    hourly: { time: HOURS, ...Object.fromEntries(hourly.split(',').map((field) => [field, HOURS.map((_, hour) => value(field, hour))])) },
  }
}

describe('openMeteoFields', () => {
  const everything = openMeteoFields('/v1/ecmwf').hourly

  it.each([
    ['/v1/dwd-icon', { current: everything, hourly: everything }],
    ['/v1/ecmwf', { hourly: everything }],
  ])('asks %s for everything the page reads', (endpoint, complete) => {
    const { raw, ...values } = normalizeOpenMeteo(answer(openMeteoFields(endpoint)), NOW)
    const { raw: completeRaw, ...completeValues } = normalizeOpenMeteo(answer(complete), NOW)
    expect(values).toEqual(completeValues)
    expect(slimOpenMeteoHourly(raw)?.time).toHaveLength(HOURS.length)
    expect(slimOpenMeteoHourly(raw)).toEqual(slimOpenMeteoHourly(completeRaw))
  })
})
