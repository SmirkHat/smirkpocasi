import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('currentSpaceWeather', () => {
  it.each([null, '', -1, 10, 'NaN'])('rejects invalid Kp %s', async Kp => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ Kp, time_tag: '2026-12-26T06:00:00' }])))
    const { currentSpaceWeather } = await import('./spaceWeather')
    await expect(currentSpaceWeather()).resolves.toBeNull()
  })

  it('parses the latest NOAA SWPC planetary Kp reading', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => [
          { time_tag: '2026-12-26T03:00:00', Kp: 1.0 },
          { time_tag: '2026-12-26T06:00:00', Kp: 5.33 },
        ],
      })),
    )
    const { currentSpaceWeather } = await import('./spaceWeather')
    await expect(currentSpaceWeather()).resolves.toEqual({
      kp: 5.33,
      observedAt: '2026-12-26T06:00:00Z',
    })
  })

  it('returns null instead of throwing when SWPC fails with an empty cache', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })))
    const { currentSpaceWeather } = await import('./spaceWeather')
    await expect(currentSpaceWeather()).resolves.toBeNull()
  })
})
