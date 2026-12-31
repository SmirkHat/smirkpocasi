import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const index = (...files: string[]) => files.map(file => '<a href="' + file + '">').join('\n')
const low = '0-20000-0-11509-20270101-0030-L.csv'
const high = '0-20000-0-11509-20270101-0030-H.csv'
const ascent = '27010100_Praha_ascent_231511.csv'

function sources(files: Record<string, string>) {
  const request = vi.fn(async (url: string) => {
    const path = url.split('/weather/')[1]
    const key = path.endsWith('/') ? path : path.split('/').at(-1)!
    return key in files ? new Response(files[key]) : new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', request)
  return request
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-01-01T01:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ČHMÚ upper-air measurements', () => {
  it('shares each station download and keeps both actual heights and the launch before midnight UTC', async () => {
    const request = sources({
      'wind_profiles/recent/': index(high, low, '0-20000-0-11509-20270101-0000-H.csv'),
      [low]: 'sep=,\r\nH[km],VEL[m/s],DIR[deg]\r\n0.258,5.000,275.000\r\n1.008,,230',
      [high]: 'sep=,\nH[km],VEL[m/s],DIR[deg]\n2.975,20,232',
      'radiosounding/Praha/recent/ascent/': index(ascent, '27010100_Praha_ascent_vypis_231511.csv'),
      [ascent]: 'sep=,\n0,0,304.100,964.080,8.300,69,3.000,156,2.800,50.00780,14.44690\n2,0,1003,891,-1.2,90,0,153,4,50,14',
    })
    const { upperAir } = await import('./upperAir')
    const [a, b] = await Promise.all([upperAir(50.45, 14.17), upperAir(50, 14.4)])
    expect(request).toHaveBeenCalledTimes(5)
    expect(a.wind.distanceKm).toBeLessThan(b.wind.distanceKm)
    expect(a.wind.levels).toEqual([
      { height: 258, speed: 18, direction: 275 },
      { height: 2975, speed: 72, direction: 232 },
    ])
    expect(a.sounding.time).toBe(Date.parse('2026-12-31T23:15:11Z'))
    expect(a.sounding.levels[1]).toEqual({ height: 1003, temperature: -1.2, humidity: 90 })
    vi.setSystemTime(new Date('2027-01-01T02:05Z'))
    expect((await upperAir(50, 14.4)).wind).toBeNull()
    expect(request.mock.calls.filter(([url]) => url.endsWith(ascent))).toHaveLength(1)
  })

  it('uses the next available station without accepting old, future or invalid profiles', async () => {
    const other = '0-20000-0-11538-20270101-0030-L.csv'
    sources({
      'wind_profiles/recent/': index(low, other, '0-20000-0-11509-20270101-0230-H.csv'),
      [low]: 'sep=,\nH[km],VEL[m/s],DIR[deg]\n0.300,4,999',
      [other]: 'sep=,\nH[km],VEL[m/s],DIR[deg]\n0.605,4,180',
      'radiosounding/Praha/recent/ascent/': index('26123106_Praha_ascent_053000.csv'),
    })
    const { upperAir } = await import('./upperAir')
    expect(await upperAir(50, 14.4)).toMatchObject({ wind: { station: 'Temelín' }, sounding: null })
  })

  it('skips foreign locations and returns no measurements on outage', async () => {
    const request = sources({})
    const { upperAir } = await import('./upperAir')
    expect(await upperAir(52, 1)).toBeNull()
    expect(request).not.toHaveBeenCalled()
    expect(await upperAir(49.2, 16.6)).toBeNull()
  })
})
