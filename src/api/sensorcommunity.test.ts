import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchSensorCommunity } from './sensorcommunity'

const PRAHA = { lat: 50.08, lon: 14.42 }

function row(id: number, values: Array<{ value_type: string; value: string }>, { indoor = 0, ageMs = 60_000, lat = 50.081, lon = 14.421 } = {}) {
  const ts = new Date(Date.now() - ageMs).toISOString().replace('T', ' ').slice(0, 19)
  return {
    timestamp: ts,
    sensor: { id },
    location: { latitude: String(lat), longitude: String(lon), indoor },
    sensordatavalues: values,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchSensorCommunity', () => {
  it('filters indoor and stale sensors, deduplicates by sensor id, and averages readings', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => [
        row(1, [{ value_type: 'temperature', value: '20' }], { indoor: 1 }),
        row(2, [{ value_type: 'temperature', value: '2' }], { ageMs: 3 * 60 * 60 * 1000 }),
        row(3, [{ value_type: 'temperature', value: '4' }], { ageMs: 10 * 60_000 }),
        row(3, [{ value_type: 'temperature', value: '6' }, { value_type: 'humidity', value: '80' }, { value_type: 'pressure_at_sealevel', value: '101325' }], { ageMs: 2 * 60_000 }),
        row(4, [{ value_type: 'temperature', value: '8' }, { value_type: 'humidity', value: '60' }], { ageMs: 60_000 }),
      ],
    }))
    vi.stubGlobal('fetch', fetchMock)

    const result: any = await fetchSensorCommunity(PRAHA)
    expect(result.temperature).toBeCloseTo(7)
    expect(result.humidity).toBeCloseTo(70)
    expect(result.pressure).toBeCloseTo(1013.25)
    expect(result.distanceKm).toBeLessThan(1)
  })

  it('returns not-applicable when no recent outdoor temperature sensor is nearby', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [] })))
    await expect(fetchSensorCommunity(PRAHA)).resolves.toMatchObject({ providerStatus: 'not-applicable' })
  })
})
