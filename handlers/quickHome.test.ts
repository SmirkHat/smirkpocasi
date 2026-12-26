import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onFakeClock } from '../src/server/fakeClock.testing'
import { MIDNIGHT, PRAHA, chmiMap, upstreams, type World } from '../src/server/upstreams.testing'
import { decodeForecast } from '../src/utils/compactHome'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
/** Friday 25 December 2026, 11:00 in Praha. */
const NOW = MIDNIGHT + 11 * HOUR

type Query = Record<string, string>
let home: any
let asked: string[]
/** How long every download takes. */
let delayMs: number

function serve(world: Partial<World> = {}) {
  const answer = upstreams({ now: NOW, mosmix: {}, wetRadar: false, chmiMap: (element) => chmiMap(Date.now(), 20, 3)(element), ...world })
  vi.stubGlobal('fetch', async (input: string) => {
    asked.push(String(input))
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    return answer(input)
  })
}

async function ask(query: Query, headers: Record<string, string> = {}) {
  const result = { status: 0, body: null as any, headers: {} as Record<string, string> }
  const res = {
    setHeader: (name: string, value: string) => void (result.headers[name] = value),
    status(code: number) {
      result.status = code
      return res
    },
    json: (body: unknown) => void (result.body = JSON.parse(JSON.stringify(body))),
    end: () => undefined,
  }
  const { tookMs } = await onFakeClock(Promise.resolve(home({ method: 'GET', query, headers }, res)))
  return { ...result, tookMs }
}

const quick = (place: Query = PRAHA) => ask({ ...place, view: 'quick' })

/** The first question starts the downloads, a moment later everything is there. */
async function warmUp(place: Query = PRAHA) {
  await quick(place)
  await vi.advanceTimersByTimeAsync(15 * SECOND)
  await quick(place)
  await vi.advanceTimersByTimeAsync(15 * SECOND)
  asked = []
}

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers({ now: NOW })
  asked = []
  delayMs = 100
  serve()
  home = (await import('./home')).default
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('/api/home?view=quick', () => {
  it('answers from memory at once, with the station readings blended in', async () => {
    await warmUp()
    const { status, body, headers, tookMs } = await quick()
    expect({ status, tookMs, cache: headers['Cache-Control'], state: headers['X-Home-Cache'] }).toEqual({
      status: 200,
      tookMs: 50,
      cache: 'public, s-maxage=30',
      state: 'QUICK',
    })
    expect(body).toMatchObject({ quick: true, partial: true, stationsMissing: false, warningsMissing: false, requestLat: 50.075, requestLon: 14.438 })
    // The stations measure 3 °C, the forecast says 5 °C.
    expect(body.consensus.consensus.temperature).toBeGreaterThan(3)
    expect(body.consensus.consensus.temperature).toBeLessThan(3.5)
    expect(body.consensus.temperatureMeasurement).toMatchObject({ stations: 5 })
    expect(body.consensus.consensus).toMatchObject({ weatherCode: 3, precipitation: 0, sunrise: 480 })
    expect(body.consensus.currentRain.state).toBe('not-raining')
    expect(body.aqi).toMatchObject({ pm10: 9, attribution: 'Data: ČHMÚ' })
    expect(body.consensus.sources.at(-1)).toMatchObject({ id: 'mosmix', attribution: 'Data: Deutscher Wetterdienst (CC BY 4.0)' })
  })

  it('has everything that the page finds in the compact answer', async () => {
    await warmUp()
    const { body } = await quick()
    const { body: compact } = await ask({ ...PRAHA, view: 'compact', wait: '1' })
    expect(Object.keys(body).filter((key) => key !== 'quick').sort()).toEqual(Object.keys(compact).sort())
    expect(Object.keys(body.consensus).sort()).toEqual(Object.keys(compact.consensus).sort())
    expect(Object.keys(body.consensus.consensus).sort()).toEqual(Object.keys(compact.consensus.consensus).sort())
    expect(body.weather).toMatchObject({ timezone: compact.weather.timezone, utc_offset_seconds: compact.weather.utc_offset_seconds })
    expect(body.weather.daily.time).toEqual(compact.weather.daily.time)
    expect(body.weather.daily).toMatchObject({ sunrise: expect.arrayContaining(['2026-12-25T08:00']), sunset: expect.arrayContaining(['2026-12-25T16:04']) })

    const [days, compactDays] = [body, compact].map(({ forecast }) => decodeForecast(forecast))
    expect(days.map(({ key, hours }) => [key, hours.length])).toEqual(compactDays.map(({ key, hours }) => [key, hours.length]))
  })

  it('asks no service with a quota and does not start the whole answer', async () => {
    await warmUp()
    await vi.advanceTimersByTimeAsync(HOUR)
    await quick()
    await vi.advanceTimersByTimeAsync(15 * SECOND)
    expect(new Set(asked.map((url) => new URL(url).hostname.split('.').slice(-2).join('.')))).toEqual(
      new Set(['chmi.cz', 'dwd.de', 'aviationweather.gov', 'avalanche.report', 'noaa.gov']),
    )
  })

  it('waits no longer than a fifth of a second on a server that has just started, and has it for the next visitor', async () => {
    delayMs = SECOND
    const first = await quick()
    expect(first.tookMs).toBeLessThanOrEqual(250)
    expect(first).toMatchObject({ status: 200, headers: { 'Cache-Control': 'no-store', 'X-Home-Cache': 'EMPTY' } })
    expect(first.body).toEqual({ quick: true, weather: null, consensus: null, forecast: null, requestLat: 50.075, requestLon: 14.438 })
    await vi.advanceTimersByTimeAsync(5 * SECOND)
    expect((await quick()).body.weather).not.toBeNull()
  })

  it('has it even for the first visitor when the files are quick', async () => {
    delayMs = 40
    expect((await quick()).body.consensus?.consensus.temperature).toBeLessThan(3.5)
  })

  it('prefers the complete answer that somebody else has got', async () => {
    await warmUp()
    const full = await ask({ ...PRAHA, view: 'compact', wait: '1' })
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    const { body, headers } = await quick()
    expect(body).toEqual({ ...full.body, quick: false })
    expect(headers).toMatchObject({ 'Cache-Control': 'public, s-maxage=30', 'X-Home-Cache': 'HIT' })
  })

  it('says when the complete answer is an older one, and does not renew it itself', async () => {
    await warmUp()
    await ask({ ...PRAHA, view: 'compact', wait: '1' })
    await vi.advanceTimersByTimeAsync(3 * MINUTE)
    asked = []
    const { body, headers } = await quick()
    expect(body).toMatchObject({ quick: false, stale: true })
    expect(headers['Cache-Control']).toBe('no-store')
    await vi.advanceTimersByTimeAsync(15 * SECOND)
    expect(asked).toEqual([])
  })

  it('does not show readings from before an outage as the present', async () => {
    await warmUp()
    serve({ chmiMap: () => new Response('', { status: 503 }) })
    await vi.advanceTimersByTimeAsync(40 * MINUTE)
    const during = await quick()
    expect(during.body.consensus.temperatureMeasurement.newestAt).toBe('2026-12-25T09:40:00.000Z')
    expect(Date.parse(during.body.updatedAt)).toBeLessThanOrEqual(NOW + MINUTE)
    expect(during.body.stale).toBe(true)
    expect(during.headers['Cache-Control']).toBe('no-store')

    await vi.advanceTimersByTimeAsync(40 * MINUTE)
    const { body } = await quick()
    expect(body).toMatchObject({ stationsMissing: true, consensus: { temperatureMeasurement: null } })
    // What is left is the forecast: 5 °C at stations that lie 100 m above Praha.
    expect(body.consensus.consensus.temperature).toBeGreaterThan(5)
  })

  it.each([['Tokio', { lat: '35.68', lon: '139.69' }], ['Berlín', { lat: '52.52', lon: '13.405' }]])(
    'has nothing for %s and does not wait to say so',
    async (_name, place) => {
      await warmUp()
      const { status, body, tookMs } = await quick(place)
      expect({ status, tookMs }).toEqual({ status: 200, tookMs: 50 })
      expect(body).toMatchObject({ quick: true, weather: null, consensus: null, forecast: null })
      expect(asked.filter((url) => url.includes('open-meteo'))).toEqual([])
    },
  )

  it('refuses coordinates that are no place', async () => {
    expect((await quick({ lat: 'x', lon: '14' })).status).toBe(400)
    expect((await quick({ lat: '50' })).status).toBe(400)
  })
})

describe('/api/home?view=quick without coordinates', () => {
  const VISITOR = { 'x-forwarded-for': '85.70.1.1', 'cf-ipcountry': 'CZ' }
  const GEO = { latitude: '50.0754', longitude: '14.4381', city: 'Prague', country: 'Czechia', country_code: 'CZ' }

  function locateIn(ms: number) {
    const others = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string) => {
      if (!String(url).includes('geojs')) return others(url)
      asked.push(url)
      await new Promise((resolve) => setTimeout(resolve, ms))
      return Response.json(GEO)
    })
  }

  it('finds the visitor and answers with the weather there, for nobody else', async () => {
    await warmUp()
    locateIn(100)
    const { body, headers } = await ask({ view: 'quick' }, VISITOR)
    expect(headers['Cache-Control']).toBe('private, no-store')
    expect(body.place).toMatchObject({ name: 'Prague', lat: 50.0754, lon: 14.4381, source: 'geojs', accuracy: 'ip' })
    // The page asks for the rest with three decimals. Both answers have to be about the same place.
    expect(body).toMatchObject({ quick: true, requestLat: 50.075, requestLon: 14.438, weather: { timezone: 'Europe/Prague' } })
  })

  it('gives up on a slow lookup, whose result then waits for the next question', async () => {
    await warmUp()
    locateIn(1200)
    const { body, headers, tookMs } = await ask({ view: 'quick' }, VISITOR)
    expect(tookMs).toBeLessThanOrEqual(600)
    expect(body).toEqual({ quick: true, weather: null, consensus: null, forecast: null })
    expect(headers['Cache-Control']).toBe('private, no-store')

    await vi.advanceTimersByTimeAsync(SECOND)
    expect((await ask({ view: 'quick' }, VISITOR)).body.place.name).toBe('Prague')
    expect(asked.filter((url) => url.includes('geojs'))).toHaveLength(1)
  })

  it('says where the visitor is also when it has no weather for the place', async () => {
    const { status, body } = await ask({ view: 'quick' }, { 'x-vercel-ip-latitude': '40.71', 'x-vercel-ip-longitude': '-74.01', 'x-vercel-ip-city': 'New%20York' })
    expect(status).toBe(200)
    expect(body).toMatchObject({ quick: true, place: { name: 'New York', source: 'vercel' }, weather: null, consensus: null, forecast: null })
  })
})
