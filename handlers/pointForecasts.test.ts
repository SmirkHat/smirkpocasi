import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchCandidateValues } from '../src/server/benchmark/candidates'
import { STATIONS } from '../src/server/benchmark/config'
import { forecastRows, hourlyValues, seriesToVerify } from '../src/server/benchmark/series'
import { fetchFrenchPoint, fetchMeteopressPoint, frenchPointSteps, meteopressSteps } from './pointForecasts'

const station = STATIONS[0]
const issued = Date.UTC(2026, 11, 31, 7, 20) / 1000
const first = Date.UTC(2026, 11, 31, 9) / 1000
const french = {
  position: { lat: 50.12, lon: 14.33 },
  updated_on: issued - 1200,
  forecast: Array.from({ length: 119 }, (_, i) => ({
    dt: first + i * 10_800, T: { value: 7 }, wind: { speed: 5 }, rain: { '6h': 0.4 },
  })),
}
const press = {
  lat: station.lat, lon: station.lon, generated: '2026-12-31T07:15:00Z',
  actual: { temp: 20, rainfall: 3 },
  meteostation_place_stn: { name: 'AMETEO', distance: 19 },
  data: { hours: {
    '2026123110': { datumcas: '2026-12-31T10:00:00+01:00', temp: 0, wind_speed: 0, rainfall: 1 },
    '2026123111': { datumcas: '2026-12-31T11:00:00+01:00', temp: 3, wind_speed: 5 },
  } },
}

describe('restricted point forecasts', () => {
  const request = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(issued * 1000)
    vi.stubGlobal('fetch', request)
    vi.stubEnv('METEOFRANCE_BENCHMARK_ENABLED', '')
    vi.stubEnv('METEOFRANCE_POINT_TOKEN', '')
    vi.stubEnv('METEOPRESS_BENCHMARK_ENABLED', '')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    request.mockReset()
  })

  it('makes no requests or availability records without permission, credentials and a limited slot', async () => {
    expect(await fetchCandidateValues(station, undefined, true)).toEqual([])
    vi.stubEnv('METEOFRANCE_BENCHMARK_ENABLED', '1')
    await expect(fetchFrenchPoint(station)).rejects.toThrow()
    await expect(fetchMeteopressPoint(station)).rejects.toThrow()
    vi.stubEnv('METEOFRANCE_POINT_TOKEN', 'example')
    vi.stubEnv('METEOPRESS_BENCHMARK_ENABLED', '1')
    expect(await fetchCandidateValues(station, undefined, false)).toEqual([])
    expect(request).not.toHaveBeenCalled()
  })

  it('keeps three-hour UTC leads after the first day without adding six-hour rain as hourly rain', async () => {
    vi.stubEnv('METEOFRANCE_BENCHMARK_ENABLED', '1')
    vi.stubEnv('METEOFRANCE_POINT_TOKEN', 'example')
    request.mockResolvedValueOnce(Response.json(french))
    const [{ provider, result }] = await fetchCandidateValues(station, undefined, true)
    expect(provider.id).toBe('meteofrance_point')
    expect(request.mock.calls[0][0].searchParams.get('lon')).toBe(String(station.lon))
    if (result.status !== 'fulfilled') throw result.reason
    const { series, inConsensus } = seriesToVerify(provider, result.value)!
    expect(inConsensus).toBe(false)
    expect(JSON.stringify(series)).not.toContain('example')
    const values = hourlyValues({ series: [series] })
    expect(values.get(first)).toEqual({ temperature: 7, wind: 18, rain: null })
    expect(values.has(first + 3600)).toBe(false)
    const rows = forecastRows(values, issued, provider.id)
    expect(rows.some(({ valid }) => valid === first + 48 * 3600)).toBe(true)
    expect(rows.every(({ rain }) => rain === null)).toBe(true)
  })

  it('keeps an outage local to its source and reads only timestamped Meteopress forecasts', async () => {
    vi.stubEnv('METEOFRANCE_BENCHMARK_ENABLED', '1')
    vi.stubEnv('METEOFRANCE_POINT_TOKEN', 'example')
    vi.stubEnv('METEOPRESS_BENCHMARK_ENABLED', '1')
    request.mockResolvedValueOnce(new Response('', { status: 403 })).mockResolvedValueOnce(Response.json(press))
    const [failed, { provider, result }] = await fetchCandidateValues(station, undefined, true)
    expect(failed.result.status).toBe('rejected')
    expect(provider.id).toBe('meteopress_point')
    if (result.status !== 'fulfilled') throw result.reason
    const { series, inConsensus } = seriesToVerify(provider, result.value)!
    expect(inConsensus).toBe(false)
    expect([...hourlyValues({ series: [series] })]).toEqual([
      [first, { temperature: 0, wind: 0, rain: null }],
      [first + 3600, { temperature: 3, wind: 18, rain: null }],
    ])
  })

  it('rejects mismatched locations, stale issues and invalid steps', () => {
    expect(() => frenchPointSteps({ ...french, position: STATIONS[1] }, station)).toThrow()
    expect(() => meteopressSteps({ ...press, generated: '2026-12-22T00:00:00Z' }, station)).toThrow()
    expect(frenchPointSteps({ ...french, forecast: [{ dt: first, T: { value: 999 }, wind: { speed: -1 } }] }, station)).toEqual([])
    expect(meteopressSteps({ ...press, data: { hours: { a: { datumcas: '2026-12-31T10:00:00', temp: 5 } } } }, station)).toEqual([])
  })

  it('skips icon-only steps at long leads without inventing a temperature or wind', () => {
    const forecast = [
      { dt: first, T: { value: null }, wind: { speed: null } },
      { dt: first + 10800, T: { value: 0 }, wind: { speed: null } },
    ]
    expect(frenchPointSteps({ ...french, forecast }, station)).toEqual([
      { time: '2026-12-31T12:00:00.000Z', temperature: 0, windSpeed: null },
    ])
  })
})
