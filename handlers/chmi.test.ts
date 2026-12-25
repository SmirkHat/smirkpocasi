import { afterEach, describe, expect, it, vi } from 'vitest'
import handler from './chmi'
import { normalizeCHMI } from '../src/api/normalizers/chmi'
import { PROVIDERS } from '../src/config/providers'
import { onFakeClock } from '../src/server/fakeClock.testing'
import { buildResult } from '../src/utils/consensusCore'

const NOW = '2026-10-30T17:20:00Z'
const feed = (values: unknown[][]) => ({ ok: true, json: async () => ({ data: { data: { values } } }) })

function call(query: Record<string, string>) {
  const result: { status?: number; body?: any } = {}
  const res = {
    setHeader() {},
    status(code: number) {
      result.status = code
      return this
    },
    json(body: unknown) {
      result.body = body
      return this
    },
  }
  return Promise.resolve(handler({ query }, res)).then(() => result)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('/api/chmi', () => {
  it('passes a bare rain gauge for the closest thermometer, but keeps its rain', async () => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('meta1')) {
          return feed([
            ['gauge', 'G', 'Srážkoměr', 17.25, 49.595, 215],
            ['full', 'F', 'Stanice', 17.28, 49.57, 210],
          ])
        }
        if (url.includes('gauge')) return feed([['gauge', 'SRA10M', NOW, 0.4]])
        return feed([
          ['full', 'T', NOW, 7.5],
          ['full', 'H', NOW, 80],
          ['full', 'F', NOW, 5],
          ['full', 'SRA10M', NOW, 0],
        ])
      }),
    )

    const { status, body } = await call({ lat: '49.594', lon: '17.251' })
    expect(status).toBe(200)
    expect(body.station.name).toBe('Stanice')
    expect(body.current).toMatchObject({ temperature: 7.5, precipitation: 0.4 })
  })

  const STATIONS = [
    ['gauge', 'G', 'Srážkoměr', 17.25, 49.595, 215],
    ['full', 'F', 'Stanice', 17.28, 49.57, 210],
    ['far', 'X', 'Vzdálený srážkoměr', 17.6, 49.57, 210],
  ]
  const FILES = {
    gauge: [['gauge', 'SRA10M', NOW, 0.4]],
    full: [['full', 'T', NOW, 7.5]],
    far: [['far', 'SRA10M', NOW, 3]],
  }
  const minutesBefore = (time: string, minutes: number) => new Date(Date.parse(time) - minutes * 60_000).toISOString()
  const minutesAgo = (minutes: number) => minutesBefore(NOW, minutes)

  /** What the page would say about the rain with ČHMÚ as its only source. */
  function currentRain(body: any) {
    const settled = PROVIDERS.filter((provider) => provider.enabled).map((provider) =>
      provider.id === 'chmi'
        ? { status: 'fulfilled', value: normalizeCHMI(body) }
        : { status: 'rejected', reason: new Error('down') },
    )
    return buildResult(settled, Date.parse(NOW)).currentRain
  }

  async function askWithSensors(sensors: unknown[][], stationFiles: Record<string, unknown[][]> = FILES) {
    vi.resetModules()
    vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] })
    const files: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('meta1')) return feed(STATIONS)
      if (url.includes('meta2')) return feed(sensors)
      const wsi = url.match(/10m-(\w+)-/)![1]
      files.push(wsi)
      return feed(stationFiles[wsi])
    })
    const fresh = (await import('./chmi')).default
    let body: any
    await fresh({ query: { lat: '49.594', lon: '17.251' } }, { setHeader() {}, status: () => ({ json: (value) => (body = value) }) })
    return { body, files }
  }

  it('downloads only stations that measure what it needs', async () => {
    const { body, files } = await askWithSensors([
      ['10M', 'gauge', 'SRA10M'],
      ['1H', 'gauge', 'T'],
      ['10M', 'full', 'T'],
    ])
    expect(files.sort()).toEqual(['full', 'gauge'])
    expect(body.current).toMatchObject({ temperature: 7.5, precipitation: 0.4 })
  })

  it('does not report rain from beyond the thermometer as if it fell next to it', async () => {
    const { body } = await askWithSensors([
      ['10M', 'full', 'T'],
      ['10M', 'far', 'SRA10M'],
    ])
    expect(body.current.temperature).toBe(7.5)
    expect(body.current.precipitation).toBeUndefined()
  })

  it.each([
    ['00:30', ['20261029']],
    ['01:03', ['20261029']],
    ['01:10', ['20261030']],
    ['17:20', ['20261030']],
  ])('at %s UTC asks only for the day whose files are out', async (time, expected) => {
    vi.resetModules()
    vi.useFakeTimers({ now: new Date(`2026-10-30T${time}:00Z`), toFake: ['Date'] })
    const measuredAt = minutesBefore(`2026-10-30T${time}:00Z`, 45)
    const asked = new Set<string>()
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('meta1')) return feed(STATIONS)
      if (url.includes('meta2') || url.includes('data-provider')) return { ok: false, status: 404 }
      const [, wsi, day] = url.match(/10m-(\w+)-(\d+)/)!
      asked.add(day)
      const isOut = day === expected[0]
      return isOut ? feed([[wsi, 'T', measuredAt, 7.5], [wsi, 'SRA10M', measuredAt, 0]]) : { ok: false, status: 404 }
    })
    const fresh = (await import('./chmi')).default
    let body: any
    await fresh({ query: { lat: '49.594', lon: '17.251' } }, { setHeader() {}, status: () => ({ json: (value) => (body = value) }) })
    expect(body.current).toMatchObject({ temperature: 7.5, time: measuredAt })
    expect([...asked]).toEqual(expected)
  })

  const BOTH = [['10M', 'gauge', 'SRA10M'], ['10M', 'full', 'T'], ['10M', 'full', 'SRA10M']]

  it.each([60, 300])('never presents rain from a gauge silent for %i minutes as rain now', async (silentFor) => {
    const { body } = await askWithSensors(BOTH, {
      gauge: [['gauge', 'SRA10M', minutesAgo(silentFor), 1.4]],
      full: [['full', 'T', minutesAgo(20), 7.5], ['full', 'SRA10M', minutesAgo(20), 0]],
    })
    expect(body.current).toMatchObject({ temperature: 7.5, precipitation: 0 })
    expect(currentRain(body)).toMatchObject({ state: 'unknown', observedMm60: null })
  })

  it('judges the age of the rain by the gauge, not by the thermometer', async () => {
    const { body } = await askWithSensors(BOTH, {
      gauge: [['gauge', 'SRA10M', minutesAgo(48), 1.4]],
      full: [['full', 'T', minutesAgo(40), 7.5]],
    })
    expect(body.current.precipitation).toBe(1.4)
    expect(currentRain(body)).toMatchObject({ state: 'unknown', observedMm60: null })
  })

  it('still reports rain that is falling, with the time and distance of its gauge', async () => {
    const { body } = await askWithSensors(BOTH, {
      gauge: [['gauge', 'SRA10M', minutesAgo(20), 0.5]],
      full: [['full', 'T', minutesAgo(20), 7.5], ['full', 'SRA10M', minutesAgo(20), 0]],
    })
    const rain = currentRain(body)
    expect(rain).toMatchObject({ state: 'raining', observedMm60: 3 })
    expect(rain.evidence[0].observedAt).toBe(minutesAgo(20))
    expect(rain.evidence[0].distanceKm).toBeLessThan(0.2)
  })
})

describe('/api/chmi, readings from the station map', () => {
  const at = (time: string) => `2026-10-30T${time}:00Z`
  const PLACE = { lat: '49.594', lon: '17.251' }
  // Six thermometers going north, about 2.2 km apart; the map lists a hundred more so that the file counts as whole.
  const NEAR = Array.from({ length: 6 }, (_, index) => [`wsi${index}`, `S${index}`, `Stanice ${index}`, 17.251, 49.6 + index * 0.02, 200 + index])
  const FAR = Array.from({ length: 100 }, (_, index) => [`far${index}`, `X${index}`, `Daleko ${index}`, 12.5, 50.2, 500])

  const czech = (value: number) => String(value).replace('.', ',')
  /** The near stations read `value`; the far ones differ, because no real file holds one temperature for the whole country. */
  const mapFile = (value: number, time: string, convert = (celsius: number) => celsius) => ({
    ok: true,
    status: 200,
    json: async () => ({
      features: [...NEAR, ...FAR].map(([, id], index) => ({
        properties: { id, value: czech(convert(index < NEAR.length ? value : value - (index % 10))), lastMeasurement: time },
      })),
    }),
  })
  const missing = { ok: false, status: 404, json: async () => ({}) }

  /** A fresh copy of the handler, because the nationwide files stay in memory. */
  async function handlerWith(answers: { T?: () => unknown; H?: () => unknown; openData?: () => unknown }) {
    vi.resetModules()
    vi.useFakeTimers({ now: new Date(NOW) })
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('meta1')) return feed([...NEAR, ...FAR])
      if (url.includes('meta2')) return missing
      if (url.includes('/10m/T/')) return answers.T?.() ?? missing
      if (url.includes('/10m/H/')) return answers.H?.() ?? missing
      return answers.openData?.() ?? missing
    })
    const fresh = (await import('./chmi')).default
    return async () => {
      let body: any
      const res = { setHeader() {}, status() { return this }, json(payload: unknown) { body = payload; return this } }
      await fresh({ query: PLACE }, res)
      return body
    }
  }

  it('sends the five closest thermometers, each with its own time and altitude', async () => {
    const ask = await handlerWith({ T: () => mapFile(4.5, at('17:10')), H: () => mapFile(80, at('17:10')) })
    const { nearby } = await ask()
    expect(nearby.map((station: any) => station.id)).toEqual(['S0', 'S1', 'S2', 'S3', 'S4'])
    expect(nearby[1]).toMatchObject({ temperature: 4.5, humidity: 80, time: at('17:10'), elevation: 201 })
  })

  it('keeps the station of the open data next to them, with the time of its own readings', async () => {
    const ask = await handlerWith({
      T: () => mapFile(4.5, at('17:10')),
      H: () => mapFile(80, at('17:10')),
      openData: () => feed([['x', 'T', at('16:50'), 5.1], ['x', 'SRA10M', at('16:50'), 0.2]]),
    })
    const { current, nearby } = await ask()
    expect(current).toMatchObject({ temperature: 5.1, time: at('16:50'), precipitation: 0.2, precipitationTime: at('16:50') })
    expect(nearby[0]).toMatchObject({ temperature: 4.5, time: at('17:10') })
  })

  it('answers from the map alone when the open data are down, and says nothing about rain', async () => {
    const ask = await handlerWith({ T: () => mapFile(4.5, at('17:10')), H: () => mapFile(80, at('17:10')) })
    const { station, current } = await ask()
    expect(station.name).toBe('Stanice 0')
    expect(current).toMatchObject({ temperature: 4.5, time: at('17:10') })
    expect(current.precipitation).toBeUndefined()
  })

  it('answers from the map within two seconds while the open data hang', async () => {
    const ask = await handlerWith({
      T: () => mapFile(4.5, at('17:10')), H: () => mapFile(80, at('17:10')), openData: () => new Promise(() => undefined),
    })
    const { value, tookMs } = await onFakeClock(ask())
    expect(value.nearby).toHaveLength(5)
    expect(tookMs).toBeLessThanOrEqual(2000)
  })

  it('says that it has no station within reach, which is not a failure', async () => {
    vi.resetModules()
    vi.stubGlobal('fetch', async (url: string) => (url.includes('meta') ? feed(NEAR) : missing))
    const fresh = (await import('./chmi')).default
    let body: any
    const res = { setHeader() {}, status() { return this }, json(payload: unknown) { body = payload; return this } }
    await fresh({ query: { lat: '50.5', lon: '12' } }, res)
    expect(body).toMatchObject({ providerStatus: 'not-applicable' })
  })

  it('answers from the open data alone when the map is down or shrinks to a few stations', async () => {
    const openData = () => feed([['x', 'T', at('16:50'), 5.1]])
    const few = { ok: true, status: 200, json: async () => ({ features: [{ properties: { id: 'S0', value: '40', lastMeasurement: NOW } }] }) }
    for (const T of [undefined, () => few]) {
      const { current, nearby } = await (await handlerWith({ T, H: T, openData }))()
      expect(current.temperature).toBe(5.1)
      expect(nearby).toEqual([])
    }
  })

  it.each([
    ['Kelvin', (celsius: number) => celsius + 273.15],
    ['Fahrenheit', (celsius: number) => celsius * 1.8 + 32],
    ['tenths of a degree', (celsius: number) => celsius * 10],
    ['zero everywhere', () => 0],
  ])('answers from the open data when the map comes in %s', async (_, convert) => {
    const ask = await handlerWith({
      T: () => mapFile(4.5, at('17:10'), convert),
      H: () => mapFile(80, at('17:10')),
      openData: () => feed([['x', 'T', at('16:50'), 5.1]]),
    })
    const { current, nearby } = await ask()
    expect(current.temperature).toBe(5.1)
    expect(nearby).toEqual([])
  })

  it.each([
    ['is missing', () => missing],
    ['hangs', () => new Promise(() => undefined)],
  ])('keeps the temperatures of the map when the humidity file %s', async (_, H) => {
    const ask = await handlerWith({ T: () => mapFile(4.5, at('17:10')), H })
    const { nearby } = (await onFakeClock(ask())).value
    expect(nearby).toHaveLength(5)
    expect(nearby[0]).toMatchObject({ temperature: 4.5, time: at('17:10'), humidity: null })
  })

  it('does not take readings from the future', async () => {
    const ask = await handlerWith({
      T: () => mapFile(4.5, at('18:10')),
      H: () => mapFile(80, at('18:10')),
      openData: () => feed([['x', 'T', at('16:50'), 5.1]]),
    })
    const { current, nearby } = await ask()
    expect(current).toMatchObject({ temperature: 5.1, time: at('16:50') })
    expect(nearby).toEqual([])
  })

  it('believes the map when the weather has just turned', async () => {
    const ask = await handlerWith({
      T: () => mapFile(17, at('17:10')),
      H: () => mapFile(80, at('17:10')),
      openData: () => feed([['x', 'T', at('16:50'), 26]]),
    })
    expect((await ask()).nearby).toHaveLength(5)
  })

  it('never pairs a temperature with a humidity from another moment', async () => {
    let humidityTime = at('17:00')
    let temperatureTime = at('17:00')
    const ask = await handlerWith({ T: () => mapFile(4.5, temperatureTime), H: () => mapFile(80, humidityTime) })
    expect((await ask()).nearby[0]).toMatchObject({ time: at('17:00'), humidity: 80 })

    // Humidity renews first: the last matching pair stays until the temperature follows.
    humidityTime = at('17:20')
    vi.setSystemTime(new Date(at('17:25')))
    expect((await ask()).nearby[0]).toMatchObject({ time: at('17:00'), humidity: 80 })

    // It never does: the pair is given up after half an hour, and the dew point with it.
    temperatureTime = at('17:10')
    vi.setSystemTime(new Date(at('17:35')))
    expect((await ask()).nearby[0]).toMatchObject({ time: at('17:10'), humidity: null })
  })
})
