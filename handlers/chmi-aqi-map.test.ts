import { afterEach, expect, it, vi } from 'vitest'
import { airMapResponse, waqiTile } from './chmi-aqi-map'

const request = (query = '') => ({ request: new Request(`https://example.test/api/map?${query}`) })

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('shows nationwide station coordinates and original classes without the home EAQI estimate', async () => {
  const station = (code: string, lon: number, id: number) => ({
    LocalityCode: code, Name: code, Localization: { LatAsNumber: 50, LonAsNumber: lon },
    MeasuringPrograms: [{ Measurements: [
      { IdRegistration: id, ComponentCode: 'INDX' },
      { IdRegistration: id + 1, ComponentCode: 'PM2_5' },
    ] }],
  })
  const now = new Date(Date.now() - 7200_000).toISOString()
  const fetcher = vi.fn(async (url: string) => url.includes('metadata')
    ? Response.json({ data: { Localities: [station('WEST', 12.4, 1), station('EAST', 18.3, 3), station('EMPTY', 14, 5)] } })
    : new Response(`id,start,type,value\n1,${now},148,4\n2,${now},8,0\n3,${now},148,0\n4,${now},8,12\n5,${now},148,\n`))
  vi.stubGlobal('fetch', fetcher)
  vi.stubEnv('WAQI_TOKEN', '')
  const response = await airMapResponse(request())
  const { stations, waqi } = await response.json()
  expect(waqi).toBe(false)
  expect(stations).toMatchObject([
    { code: 'EAST', lat: 50, lon: 18.3, indexLevel: null, pm25: 12 },
    { code: 'WEST', lat: 50, lon: 12.4, indexLevel: '2B', pm25: 0, updatedAt: now },
  ])
  expect(stations[0]).not.toHaveProperty('aqi')
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('does not request WAQI without a key or for out-of-range tile coordinates', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  vi.stubEnv('WAQI_TOKEN', ' ')
  expect((await waqiTile(request('z=2&x=3&y=0'))).status).toBe(404)
  vi.stubEnv('WAQI_TOKEN', 'private')
  for (const query of ['z=2&x=4&y=0', 'z=17&x=1&y=0', 'z=0&x=-1&y=0', 'z=0&x=0']) {
    expect((await waqiTile(request(query))).status).toBe(400)
  }
  expect(fetcher).not.toHaveBeenCalled()
})

it('passes through only live PNG tiles and keeps token-bearing upstream errors private', async () => {
  vi.stubEnv('WAQI_TOKEN', 'private')
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response('tile', { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public' } }))
    .mockResolvedValueOnce(new Response('private'))
    .mockRejectedValueOnce(new Error('private'))
  vi.stubGlobal('fetch', fetcher)
  const tile = () => waqiTile(request('z=2&x=3&y=0'))
  const response = await tile()
  expect(fetcher.mock.calls[0][0].href).toBe('https://tiles.aqicn.org/tiles/usepa-aqi/2/3/0.png?token=private')
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.text()).toBe('tile')
  for (const error of [await tile(), await tile()]) {
    expect(error.status).toBe(502)
    expect(await error.text()).toBe('')
  }
})
