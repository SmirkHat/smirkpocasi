import { afterEach, describe, expect, it, vi } from 'vitest'
import handler from './weather'
import { runLegacyJson } from '../src/server/runLegacyHandler'
import { currentHourlyValue } from '../src/utils/forecast'

const HOUR = 3_600_000
const START = Date.parse('2026-12-24T23:00:00Z')

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('/api/weather', () => {
  it('returns seven days of hours that start at their time, the last one with its rain', async () => {
    const upstream = vi.fn(async (url: string) => {
      const days = Number(new URL(url).searchParams.get('forecast_days'))
      const hours = Array.from({ length: days * 24 }, (_, hour) => hour)
      return Response.json({
        utc_offset_seconds: 3600,
        hourly: {
          time: hours.map((hour) => new Date(START + (hour + 1) * HOUR).toISOString().slice(0, 16)),
          temperature_2m: hours,
          precipitation: hours,
          precipitation_probability: hours,
        },
        daily: { time: hours.slice(0, days), temperature_2m_max: hours.slice(0, days) },
      })
    })
    vi.stubGlobal('fetch', upstream)

    const body: any = await runLegacyJson(handler as any, { lat: '50', lon: '14' })
    expect(body.hourly.time).toHaveLength(7 * 24)
    expect(body.hourly.temperature_2m.at(-1)).toBe(7 * 24 - 1)
    expect(body.hourly.precipitation.at(-1)).toBe(7 * 24)
    expect(body.daily.temperature_2m_max).toHaveLength(7)

    vi.useFakeTimers({ now: START + 14 * HOUR + 20 * 60_000, toFake: ['Date'] })
    expect(currentHourlyValue(body.hourly, 'precipitation_probability', body.utc_offset_seconds)).toBe(15)
  })
})
