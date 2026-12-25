import { afterEach, describe, expect, it, vi } from 'vitest'
import handler from './weather'
import { runLegacyJson } from '../src/server/runLegacyHandler'

const HOUR = 3_600_000
const START = Date.parse('2026-12-24T23:00:00Z')

afterEach(() => {
  vi.unstubAllGlobals()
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
    // The chance stamped 15:00 is for the hour that starts at 14:00.
    expect(body.hourly.time[14]).toBe('2026-12-25T14:00')
    expect(body.hourly.precipitation_probability[14]).toBe(15)
    expect(body.yesterday).toBeNull()
  })

  it('keeps only the extremes of yesterday, so that the hours and days still start today', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const params = new URL(url).searchParams
      const days = Number(params.get('forecast_days')) + Number(params.get('past_days'))
      const hours = Array.from({ length: days * 24 }, (_, hour) => hour)
      const day = (index: number) => new Date(START + HOUR + (index - 1) * 24 * HOUR).toISOString().slice(0, 10)
      return Response.json({
        utc_offset_seconds: 3600,
        hourly: {
          time: hours.map((hour) => new Date(START + (hour - 24 + 1) * HOUR).toISOString().slice(0, 16)),
          temperature_2m: hours.map((hour) => (hour === 3 ? null : hour < 24 ? -hour : hour)),
          precipitation: hours,
        },
        daily: { time: Array.from({ length: days }, (_, index) => day(index)), uv_index_max: Array.from({ length: days }, (_, index) => index) },
      })
    })

    const body: any = await runLegacyJson(handler as any, { lat: '50', lon: '14' })
    expect(body.yesterday).toEqual({ date: '2026-12-24', tempMin: -23, tempMax: 0, daytimeMax: -8 })
    expect(body.hourly.time[0]).toBe('2026-12-25T00:00')
    expect(body.hourly.time).toHaveLength(7 * 24)
    expect(body.hourly.precipitation[0]).toBe(25)
    expect(body.daily).toEqual({
      time: ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'],
      uv_index_max: [1, 2, 3, 4, 5, 6, 7],
    })
  })
})
