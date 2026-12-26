import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onFakeClock } from '../src/server/fakeClock.testing'
import { nextRequest } from '../src/utils/nextRequest'

const build = vi.hoisted(() => vi.fn())
const weather = vi.hoisted(() => vi.fn())
const warningsHandler = vi.hoisted(() => vi.fn())
const yesterday = vi.hoisted(() => vi.fn())
const radar = vi.hoisted(() => vi.fn())
const fallen = vi.hoisted(() => vi.fn())
const written = vi.hoisted(() => vi.fn())
const river = vi.hoisted(() => vi.fn())

vi.mock('../src/server/fetchProvidersServer', () => ({
  buildServerConsensus: build,
  withTimeout: (promise: Promise<unknown>) => promise,
}))
vi.mock('../src/server/runLegacyHandler', () => ({
  runLegacyHandler: async () => ({ ok: true, status: 200, body: {} }),
  runLegacyJson: weather,
}))
vi.mock('../src/server/radarRain', () => ({ radarRainAhead: radar }))
vi.mock('../src/server/fallenRain', () => ({ fallenRainAt: fallen }))
vi.mock('../src/server/mountains', () => ({ mountainFiles: async () => null, mountainReport: () => null }))
vi.mock('../src/server/writtenForecast', () => ({ writtenForecastAt: written }))
vi.mock('../src/server/spaceWeather', () => ({ currentSpaceWeather: async () => null, spaceWeatherAtHand: () => null }))
vi.mock('../src/api/aqi', () => ({ fetchAQI: async () => null }))

vi.mock('../src/server/benchmark/collector', () => ({ benchmarkDatabase: () => ({ db: {} }) }))
vi.mock('../src/server/benchmark/yesterday', () => ({ yesterdayCheck: yesterday }))
vi.mock('./warnings', () => ({ default: warningsHandler }))
vi.mock('./hydro', () => ({ floodForecastNearby: river }))

const SECOND = 1000
const START = 1_800_000_000_000

type Answer = { status?: number; body?: any; headers: Record<string, string> }

function call(handler: any, lat: number, view = 'full', lon = 16.6): Promise<Answer> {
  const result: Answer = { headers: {} }
  const res = {
    setHeader(name: string, value: string) {
      result.headers[name] = value
    },
    status(code: number) {
      result.status = code
      return this
    },
    json(body: unknown) {
      result.body = body
      return this
    },
    end() {
      return this
    },
  }
  return Promise.resolve(handler({ method: 'GET', query: { lat: String(lat), lon: String(lon), ...(view && { view }) } }, res)).then(() => result)
}

// A later microtask is enough: the mocked upstreams answer at once.
const settle = () => vi.advanceTimersByTimeAsync(0)
const later = <T,>(value: T, ms: number) => new Promise<T>((resolve) => setTimeout(resolve, ms, value))
const goTo = (ms: number) => vi.setSystemTime(START + ms)

function consensus(temperature: number, partial = false) {
  return { consensus: { temperature }, sources: [], forecastSeries: [], partial }
}

async function freshHandler() {
  vi.resetModules()
  return (await import('./home')).default
}

beforeEach(() => {
  build.mockReset()
  weather.mockReset().mockResolvedValue({})
  radar.mockReset().mockResolvedValue(null)
  written.mockReset().mockResolvedValue([])
  river.mockReset().mockResolvedValue(null)
  vi.useFakeTimers({ now: START })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('/api/home memory cache', () => {
  it('serves a recent bundle as it is', async () => {
    build.mockResolvedValue(consensus(10))
    const handler = await freshHandler()
    expect((await call(handler, 49.1)).headers['X-Home-Cache']).toBe('MISS')
    goTo(60 * SECOND)
    const second = await call(handler, 49.1)
    expect(second.headers['X-Home-Cache']).toBe('HIT')
    expect(second.body.stale).toBeUndefined()
    expect(build).toHaveBeenCalledTimes(1)
  })

  it('answers an older bundle at once, says so, and refreshes behind it', async () => {
    build.mockResolvedValueOnce(consensus(10)).mockResolvedValueOnce(consensus(12))
    const handler = await freshHandler()
    await call(handler, 49.2)

    goTo(120 * SECOND)
    const stale = await call(handler, 49.2)
    expect(stale.headers['X-Home-Cache']).toBe('STALE')
    expect(stale.headers['Cache-Control']).toBe('no-store')
    expect(stale.body.stale).toBe(true)
    expect(stale.body.consensus.consensus.temperature).toBe(10)

    await settle()
    const fresh = await call(handler, 49.2)
    expect(fresh.headers['X-Home-Cache']).toBe('HIT')
    expect(fresh.body.stale).toBeUndefined()
    expect(fresh.body.consensus.consensus.temperature).toBe(12)
    expect(build).toHaveBeenCalledTimes(2)
  })

  it('passes on the river forecast, and is complete also when that fails', async () => {
    build.mockResolvedValue(consensus(10))
    const handler = await freshHandler()
    const forecast = { name: 'Bakov nad Jizerou' }
    river.mockResolvedValueOnce(forecast).mockRejectedValueOnce(new Error('ČHMÚ is down'))
    expect((await call(handler, 49.31, 'compact')).body.river).toEqual(forecast)

    const without = await call(handler, 49.32)
    expect(without.body).toMatchObject({ river: null, partial: false, sideSourceFailed: false })
    expect(without.headers['Cache-Control']).toContain('s-maxage=90')
  })

  it('gives caches only what is left of the five minutes', async () => {
    build.mockResolvedValue(consensus(10))
    const handler = await freshHandler()
    expect((await call(handler, 49.7)).headers['Cache-Control']).toBe('public, s-maxage=90, stale-while-revalidate=210')
    goTo(60 * SECOND)
    expect((await call(handler, 49.7)).headers['Cache-Control']).toBe('public, s-maxage=30, stale-while-revalidate=210')
  })

  it('serves the compact and the whole bundle from one build, at every age', async () => {
    build.mockResolvedValue(consensus(10))
    const handler = await freshHandler()
    const compact = await call(handler, 49.75, 'compact')
    expect(compact.body.forecast).toBeDefined()
    expect(compact.body.consensus.forecastSeries).toBeUndefined()
    const whole = await call(handler, 49.75)
    expect(whole.headers['X-Home-Cache']).toBe('HIT')
    expect(whole.body.forecast).toBeUndefined()
    expect(whole.body.consensus.forecastSeries).toEqual([])
    goTo(120 * SECOND)
    expect((await call(handler, 49.75, 'compact')).body).toMatchObject({ stale: true, forecast: { days: [] } })
  })

  it('carries the radar half of the rain nowcast, and stays complete without it', async () => {
    const rain = { observedAt: '2027-01-15T08:00:00.000Z', steps: [{ logOdds: -7.12, mmPerHour: 0 }] }
    build.mockResolvedValue(consensus(10))
    radar.mockResolvedValueOnce(rain)
    const handler = await freshHandler()
    expect((await call(handler, 49.76, 'compact')).body.radarRain).toEqual(rain)
    expect((await call(handler, 49.76)).body.radarRain).toEqual(rain)
    const without = await call(handler, 49.77)
    expect(without.body.radarRain).toBeNull()
    expect(without.headers['X-Home-Cache']).toBe('MISS')
    expect((await call(handler, 49.77)).headers['X-Home-Cache']).toBe('HIT')
  })

  it('carries what has fallen in Czechia, and does not ask for it elsewhere', async () => {
    const rain = { until: '2027-01-15T07:00:00.000Z', hourlyMm: Array(24).fill(0.14) }
    build.mockResolvedValue(consensus(10))
    fallen.mockResolvedValue(rain)
    const handler = await freshHandler()
    expect((await call(handler, 49.78, 'compact')).body.fallenRain).toEqual(rain)
    fallen.mockClear()
    expect((await call(handler, 48.1, 'compact', 17.1)).body.fallenRain).toBeNull()
    expect(fallen).not.toHaveBeenCalled()
  })

  it('knows the usual maxima of a place in Czechia once it knows its height', async () => {
    build.mockImplementation(async () => consensus(7))
    const handler = await freshHandler()
    expect((await call(handler, 49.2)).body.normalMaxima).toBeNull()

    weather.mockImplementation(async () => ({ elevation: 215 }))
    const [compact, full] = [await call(handler, 49.21, 'compact'), await call(handler, 49.21)]
    expect(compact.body.normalMaxima).toHaveLength(12)
    expect(full.body.normalMaxima).toEqual(compact.body.normalMaxima)
    // Bratislava has a forecast but no Czech stations around it.
    expect((await call(handler, 48.15, 'full', 17.11)).body.normalMaxima).toBeNull()
  })

  it('still sends the Aladin rain strip to installed apps, which ask without a view', async () => {
    const aladin = { nowCasting: { nowIdx: 0, moments: [{ rainAmountMillimetersPerHour: 1.5 }] } }
    build.mockResolvedValue({ ...consensus(10), aladin })
    const handler = await freshHandler()
    expect((await call(handler, 49.78, '')).body.consensus.aladin).toEqual(aladin)
    expect((await call(handler, 49.78, 'compact')).body.consensus).not.toHaveProperty('aladin')
  })

  it('starts one refresh however many clients ask for the older bundle', async () => {
    build.mockResolvedValue(consensus(10))
    const handler = await freshHandler()
    await call(handler, 49.3)
    goTo(120 * SECOND)
    await Promise.all([call(handler, 49.3), call(handler, 49.3), call(handler, 49.3)])
    await settle()
    expect(build).toHaveBeenCalledTimes(2)
  })

  it('never serves a bundle older than five minutes without rebuilding it', async () => {
    build.mockResolvedValueOnce(consensus(10)).mockResolvedValueOnce(consensus(12))
    const handler = await freshHandler()
    await call(handler, 49.4)
    goTo(301 * SECOND)
    const answer = await call(handler, 49.4)
    expect(answer.headers['X-Home-Cache']).toBe('MISS')
    expect(answer.body.consensus.consensus.temperature).toBe(12)
  })

  it('does not keep an incomplete bundle', async () => {
    build.mockResolvedValue(consensus(10, true))
    const handler = await freshHandler()
    for (let request = 0; request < 2; request += 1) {
      const partial = await call(handler, 49.5)
      expect(partial.headers['X-Home-Cache']).toBe('PARTIAL')
      expect(partial.headers['Cache-Control']).toBe('no-store')
      await settle()
    }
  })

  it('a failed refresh leaves the older bundle usable', async () => {
    build.mockResolvedValueOnce(consensus(10)).mockRejectedValueOnce(new Error('upstream down'))
    const handler = await freshHandler()
    await call(handler, 49.6)
    goTo(120 * SECOND)
    await call(handler, 49.6)
    await settle()
    const again = await call(handler, 49.6)
    expect(again.status).toBe(200)
    expect(again.body.consensus.consensus.temperature).toBe(10)
  })

  it('answers an error rather than an outdated bundle when everything is down', async () => {
    build.mockResolvedValueOnce(consensus(10)).mockRejectedValue(new Error('upstream down'))
    const handler = await freshHandler()
    await call(handler, 49.8)
    goTo(3 * 60 * 60 * SECOND)
    const answer = await call(handler, 49.8)
    expect(answer.status).toBe(502)
    expect(answer.body.weather).toBeUndefined()
  })

  it('shows the consensus of the other models when only the Open-Meteo baseline is down', async () => {
    build.mockResolvedValue(consensus(10))
    weather.mockRejectedValue(new Error('Open-Meteo 429'))
    const handler = await freshHandler()
    const answer = await call(handler, 49.9)
    expect(answer.status).toBe(200)
    expect(answer.body).toMatchObject({ weather: null, consensus: { consensus: { temperature: 10 } } })
  })

  it('fails when neither the baseline nor any model has a temperature', async () => {
    build.mockResolvedValue({ consensus: { temperature: null }, sources: [], partial: false })
    weather.mockRejectedValue(new Error('Open-Meteo 429'))
    const handler = await freshHandler()
    expect((await call(handler, 49.95)).status).toBe(502)
  })
})

describe('/api/home with a side source that stays broken', () => {
  const PRAHA = 50.07
  const LONDON = [51.507, 'compact', -0.128] as const
  const warningsDown = () =>
    weather.mockImplementation(async (handler) => {
      if (handler === warningsHandler) throw new Error('CAP fetch 503')
      return { timezone: 'Europe/London' }
    })

  it('remembers its page for 45 s, then shows it while a new one is built', async () => {
    build.mockResolvedValue(consensus(10))
    warningsDown()
    const handler = await freshHandler()
    const states = []
    for (const second of [0, 20, 40, 60]) {
      goTo(second * SECOND)
      const { headers } = await call(handler, PRAHA)
      states.push(`${headers['X-Home-Cache']} ${headers['Cache-Control']}`)
      await settle()
    }
    expect(states).toEqual(['MISS public, s-maxage=45', 'HIT public, s-maxage=25', 'HIT public, s-maxage=5', 'STALE no-store'])
    expect(build).toHaveBeenCalledTimes(2)
  })

  it('tells the page that warnings are missing, so silence does not read as a quiet day', async () => {
    build.mockResolvedValue(consensus(10))
    warningsDown()
    const handler = await freshHandler()
    const { body } = await call(handler, PRAHA, 'compact')
    expect(body).toMatchObject({ warnings: [], warningsMissing: true, partial: false })
    expect(nextRequest(body, false)).toMatchObject({ afterMs: 60 * SECOND })

    weather.mockResolvedValue({ warnings: [] })
    goTo(61 * SECOND)
    await call(handler, PRAHA)
    await settle()
    expect((await call(handler, PRAHA)).body.warningsMissing).toBe(false)
  })

  it('sends coming warnings only to pages that say when they start', async () => {
    build.mockResolvedValue(consensus(10))
    const hours = (count: number) => new Date(START + count * 3600 * SECOND).toISOString()
    const inForce = { event: 'Silný vítr', onset: hours(-1), expires: hours(5) }
    const coming = { event: 'Silná ledovka', onset: hours(40), expires: hours(50) }
    const noStart = { event: 'Smogová situace', onset: null, expires: hours(5) }
    weather.mockResolvedValue({ warnings: [coming, inForce, noStart] })
    const handler = await freshHandler()
    const events = async (view: string) => (await call(handler, PRAHA, view)).body.warnings.map(({ event }) => event)

    expect(await events('compact')).toEqual(['Silná ledovka', 'Silný vítr', 'Smogová situace'])
    expect(await events('full')).toEqual(['Silná ledovka', 'Silný vítr', 'Smogová situace'])
    expect(await events('')).toEqual(['Silný vítr', 'Smogová situace'])
  })

  it('looks for the station of yesterday with the altitude of the place', async () => {
    build.mockResolvedValue(consensus(10))
    yesterday.mockReturnValue({ station: 'Ostrava Mošnov' })
    vi.stubEnv('BENCHMARK_DATA_DIR', '/data')
    try {
      const handler = await freshHandler()
      weather.mockResolvedValue({ elevation: 300 })
      expect((await call(handler, PRAHA)).body.yesterday).toEqual({ station: 'Ostrava Mošnov' })
      weather.mockResolvedValue({})
      await call(handler, ...LONDON)
      expect(yesterday.mock.calls.map(([, place]) => place.elevation)).toEqual([300, null])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('does not ask for ČHMÚ warnings where they cannot apply', async () => {
    build.mockResolvedValue(consensus(10))
    warningsDown()
    const handler = await freshHandler()
    const answer = await call(handler, ...LONDON)
    expect(weather.mock.calls.some(([asked]) => asked === warningsHandler)).toBe(false)
    expect(answer.headers['Cache-Control']).toBe('public, s-maxage=90, stale-while-revalidate=210')
    expect(answer.body).toMatchObject({ warnings: [], warningsMissing: false })
  })
})

describe('/api/home follow-up requests', () => {
  /** Answers early without a slow source, but knows the complete result once somebody waits for it. */
  function slowSource(completeAfterMs: number) {
    build.mockImplementation(async (_location, { patient = false } = {}) =>
      patient ? later(consensus(12), completeAfterMs) : consensus(10, true),
    )
  }

  it('finishes the refresh behind a stale answer, so the follow-up gets it', async () => {
    build.mockResolvedValueOnce(consensus(8))
    const handler = await freshHandler()
    await call(handler, 49.1)

    slowSource(2 * SECOND)
    goTo(240 * SECOND)
    expect((await call(handler, 49.1)).headers['X-Home-Cache']).toBe('STALE')
    await vi.advanceTimersByTimeAsync(2.5 * SECOND)
    const followUp = await call(handler, 49.1)
    expect(followUp.headers['X-Home-Cache']).toBe('HIT')
    expect(followUp.body.consensus.consensus.temperature).toBe(12)
  })

  it('lets the follow-up of a provisional answer wait for sources that are still on their way', async () => {
    slowSource(3 * SECOND)
    const handler = await freshHandler()
    expect((await call(handler, 49.2)).headers['X-Home-Cache']).toBe('PARTIAL')
    await vi.advanceTimersByTimeAsync(2.5 * SECOND)
    const { value: followUp } = await onFakeClock(call(handler, 49.2))
    expect(followUp.headers['X-Home-Cache']).toBe('MISS')
    expect(followUp.body).toMatchObject({ partial: false, consensus: { consensus: { temperature: 12 } } })
  })

  it('has the words of ČHMÚ in the follow-up when the first visitor of a server came too early for them', async () => {
    slowSource(3 * SECOND)
    const words = [{ headline: 'Na Boží hod teplo' }]
    const downloadMs = 2 * SECOND
    written.mockImplementation((_lat: number, _lon: number, maxWaitMs: number) => (maxWaitMs < downloadMs ? later([], maxWaitMs) : later(words, downloadMs)))
    const handler = await freshHandler()
    const { value: first } = await onFakeClock(call(handler, 49.2))
    expect(first.body).toMatchObject({ partial: true, writtenForecast: [] })
    await vi.advanceTimersByTimeAsync(2.5 * SECOND)
    const { value: followUp } = await onFakeClock(call(handler, 49.2))
    expect(followUp.body).toMatchObject({ partial: false, writtenForecast: words })
  })

  it('does not make another visitor wait for the slow source', async () => {
    slowSource(5000)
    const handler = await freshHandler()
    await call(handler, 49.3)
    goTo(0.5 * SECOND)
    const { value: other, tookMs } = await onFakeClock(call(handler, 49.3))
    expect(other.headers['X-Home-Cache']).toBe('PARTIAL')
    expect(tookMs).toBeLessThan(500)
  })
})

describe('/api/home on a host that slept or changed its clock', () => {
  it('does not finish a build from before the sleep', async () => {
    let finishOld: (value: unknown) => void = () => undefined
    build.mockImplementationOnce(() => new Promise((resolve) => (finishOld = resolve))).mockResolvedValue(consensus(6))
    const handler = await freshHandler()
    const before = call(handler, 49.4)
    await settle()
    goTo(2 * 3600 * SECOND)
    const after = await call(handler, 49.4)
    expect(after.body.consensus.consensus.temperature).toBe(6)
    finishOld(consensus(4))
    await before
    expect((await call(handler, 49.4)).body.consensus.consensus.temperature).toBe(6)
  })

  it('treats a bundle from the future as expired', async () => {
    build.mockResolvedValueOnce(consensus(10)).mockResolvedValueOnce(consensus(12))
    const handler = await freshHandler()
    await call(handler, 49.5)
    goTo(-3600 * SECOND)
    const answer = await call(handler, 49.5)
    expect(answer.body.consensus.consensus.temperature).toBe(12)
    expect(answer.headers['Cache-Control']).toBe('public, s-maxage=90, stale-while-revalidate=210')
  })
})

describe('/api/home abroad', () => {
  const NEW_YORK = [40.713, 'compact', -74.006] as const

  it('fails when the time zone of the place is unknown, instead of labelling Prague time as local', async () => {
    build.mockResolvedValue(consensus(10))
    weather.mockRejectedValue(new Error('Open-Meteo 429'))
    const handler = await freshHandler()
    expect((await call(handler, ...NEW_YORK)).status).toBe(502)
    expect((await call(handler, 48.72, 'compact', 21.26)).status).toBe(200)
  })

  it('answers a page from before the time zone change in Prague time', async () => {
    build.mockResolvedValue(consensus(10))
    weather.mockImplementation(async (_handler, query) =>
      query.timezone === 'Europe/Prague'
        ? { timezone: 'Europe/Prague', utc_offset_seconds: 3600, hourly: { time: ['2027-01-15T00:00'] } }
        : { timezone: 'America/New_York', utc_offset_seconds: -18000, hourly: { time: ['2027-01-15T00:00'] } },
    )
    const handler = await freshHandler()
    const zoneFor = async (view: string) => (await call(handler, 40.713, view, -74.006)).body.weather.timezone
    expect(await zoneFor('compact')).toBe('America/New_York')
    expect(await zoneFor('full')).toBe('America/New_York')
    expect(await zoneFor('')).toBe('Europe/Prague')
  })

  it('spends no second request on places that share the clock with Prague', async () => {
    build.mockResolvedValue(consensus(10))
    weather.mockResolvedValue({ timezone: 'Europe/Vienna', utc_offset_seconds: 3600, hourly: { time: ['2027-01-15T00:00'] } })
    const handler = await freshHandler()
    await call(handler, 48.2, '', 16.37)
    expect(weather.mock.calls.filter(([, query]) => query.timezone)).toHaveLength(0)
  })
})
