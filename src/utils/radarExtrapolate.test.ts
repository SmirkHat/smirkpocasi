import { afterEach, describe, expect, it, vi } from 'vitest'
import { estimateMotion, moveFrame } from './radarExtrapolate'
import type { RadarFrame } from './radarFrames'

const wind = (speed: number | null, from: number) =>
  vi.stubGlobal('fetch', async () => Response.json({ hourly: { wind_speed_700hPa: [speed], wind_direction_700hPa: [from] } }))

afterEach(() => vi.unstubAllGlobals())

describe('moving the last radar picture', () => {
  it('goes where the wind blows, at its speed', async () => {
    wind(60, 270)
    const motion = await estimateMotion(50, 14)
    expect(motion.latPerMin).toBeCloseTo(0)
    // A west wind of 60 km/h moves rain 1 km a minute to the east.
    expect(motion.lonPerMin * 111.32 * Math.cos((50 * Math.PI) / 180)).toBeCloseTo(1)
    wind(60, 0)
    expect((await estimateMotion(50, 14)).latPerMin).toBeCloseTo(-1 / 111.32)
  })

  it('makes no estimate without the wind', async () => {
    wind(null, 270)
    expect(await estimateMotion(50, 14)).toBeNull()
    vi.stubGlobal('fetch', async () => new Response('', { status: 429 }))
    expect(await estimateMotion(50, 14)).toBeNull()
  })

  it('gives six frames that are marked as an estimate', () => {
    const last = { id: 'rainviewer-1', source: 'rainviewer', kind: 'history', timeMs: 0, path: '/a' } as RadarFrame
    const frames = moveFrame(last, { latPerMin: 0.01, lonPerMin: 0.02 })
    expect(frames.map(({ timeMs }) => timeMs / 60_000)).toEqual([10, 20, 30, 40, 50, 60])
    expect(frames.every(({ kind, extrapolated, path }) => kind === 'nowcast' && extrapolated && path === '/a')).toBe(true)
    expect(frames[5]).toMatchObject({ id: 'rainviewer-1+60', shiftLat: 0.6, shiftLon: 1.2 })
  })
})
