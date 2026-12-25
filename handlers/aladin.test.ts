import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeAladin } from '../src/api/normalizers/aladin'
import { onFakeClock } from '../src/server/fakeClock.testing'
import { runLegacyJson } from '../src/server/runLegacyHandler'
import { extractForecastSeries } from '../src/utils/forecastSeries'
import { buildMergedForecastDays } from '../src/utils/hourlyForecast'
import churanov from './fixtures/aladin-churanov.json'

afterEach(() => vi.unstubAllGlobals())

/** The handler remembers a silent service for everybody, so each test starts with its own copy. */
async function freshHandler() {
  vi.resetModules()
  return (await import('./aladin')).default as any
}

// Recorded for Praha on 24 December 2026 from 21:00 on. MET Norway said 275, 256 and 261°, fifteen other sources 208 to 290°.
const RECORDED = {
  forecastTimeIso: '2026-12-24 21:00:00',
  forecastLength: 3,
  weatherIconNames: [],
  parameterValues: { TEMPERATURE: [5, 5, 5], WIND_SPEED: [3.4, 3.1, 2.8], WIND_DIRECTION: [85.07996, 92.49026, 285.5] },
}

it('says where the wind comes from, now and in every hour of the forecast', async () => {
  vi.stubGlobal('fetch', async () => Response.json(RECORDED))
  const answer = (await runLegacyJson(await freshHandler(), { lat: '50.075', lon: '14.438' })) as typeof RECORDED
  const now = Date.parse('2026-12-24T22:00:00+01:00')

  const value = normalizeAladin(answer, now)
  expect(value.windDirection).toBeCloseTo(272.5, 1)
  const series = extractForecastSeries({ id: 'aladin', weight: 5 }, value, new Set())
  const { days } = buildMergedForecastDays({ forecastSeries: [series] })
  expect(days.flatMap((day) => day.hours).map((hour) => Math.round(hour.windDirection!))).toEqual([265, 272, 106])
  expect(answer.parameterValues.WIND_SPEED).toEqual(RECORDED.parameterValues.WIND_SPEED)
})

const HOUR_MS = 3_600_000
const START = Date.parse(churanov.start)

/** ČHMÚ's answer for Churáňov on 25 December 2026, as recorded. */
function pointService(change: (hour: Record<string, unknown>, index: number) => Record<string, unknown> = (hour) => hour) {
  const columns = Object.entries(churanov.chmi) as [string, (number | null)[]][]
  const data = churanov.chmi.t2m.map((_, index) =>
    change({ validityTime: new Date(START + index * HOUR_MS).toISOString(), ...Object.fromEntries(columns.map(([name, values]) => [name, values[index]])) }, index),
  )
  return Response.json({ data })
}

const fromMirror = (url: string) => url.includes('oblacno')

async function forecast(point: () => Response | Promise<Response>) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    return fromMirror(url) ? Response.json(churanov.mirror) : point()
  })
  const value = normalizeAladin(await runLegacyJson(await freshHandler(), { lat: '49.068', lon: '13.615' }), START + 5 * HOUR_MS)
  const { days } = buildMergedForecastDays({ forecastSeries: [extractForecastSeries({ id: 'aladin', weight: 5 }, value, new Set())] })
  const hours = days.flatMap((day) => day.hours).filter((hour) => hour.temperature !== null)
  return { value, hours, usedMirror: asked.some(fromMirror) }
}

describe('ČHMÚ point service', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: START + 5 * HOUR_MS }))
  afterEach(() => vi.useRealTimers())

  it('gives the numbers of the mirror for the same run, and 18 hours more', async () => {
    const own = await forecast(pointService)
    const mirror = await forecast(() => new Response('', { status: 503 }))
    expect([own.usedMirror, mirror.usedMirror]).toEqual([false, true])
    expect(mirror.hours).toHaveLength(54)
    expect(own.hours).toHaveLength(73)

    for (const [index, hour] of mirror.hours.entries()) {
      const same = own.hours[index]
      expect(same.time).toEqual(hour.time)
      expect(Math.abs(same.temperature! - hour.temperature!)).toBeLessThan(0.06)
      expect(Math.abs(same.windSpeed! - hour.windSpeed!)).toBeLessThan(0.25)
      if (hour.windSpeed! > 4) expect(Math.abs(same.windDirection! - hour.windDirection!)).toBeLessThan(1)
      // Up to the present the mirror puts radar in place of the model's rain. The merge calls less than 0.1 mm dry.
      if (index >= 7 && index < 53) expect(Math.abs(same.precipMm! - hour.precipMm!)).toBeLessThan(0.1)
    }
  })

  it('does not read a gust of zero as calm', async () => {
    expect((await forecast(() => pointService((hour) => ({ ...hour, windGustSpeed: 0 })))).value.windGust).toBeNull()
    expect((await forecast(() => pointService((hour) => ({ ...hour, windGustSpeed: 12 })))).value.windGust).toBeCloseTo(43.2)
  })

  it.each([
    ['is down', () => new Response('', { status: 502 })],
    ['does not know the place', () => Response.json({ code: 301, message: 'Unknown projection' }, { status: 404 })],
    ['hangs', () => Promise.reject(new DOMException('timeout', 'TimeoutError'))],
    ['sends something else', () => Response.json({ data: [] })],
    ['misses an hour', () => pointService((hour, index) => (index < 9 ? hour : { ...hour, validityTime: new Date(START + (index + 1) * HOUR_MS).toISOString() }))],
    ['misses a temperature', () => pointService((hour, index) => (index === 30 ? { ...hour, t2m: null } : hour))],
  ])('leaves the forecast to the mirror when it %s', async (_name, point) => {
    const { usedMirror, hours } = await forecast(point)
    expect(usedMirror).toBe(true)
    expect(hours).toHaveLength(54)
  })

  it.each([
    ['cloudsTot', ['cloudCover', 'weatherCode'], ['weatherCode']],
    ['prec', ['precipitation'], ['precipMm']],
    ['windSpeed', ['windSpeed'], ['windSpeed']],
    ['windDirection', ['windDirection'], ['windDirection']],
    ['windGustSpeed', ['windGust'], []],
    ['rh2m', ['humidity'], []],
    ['mslp', ['pressure'], []],
  ])('knows nothing about %s once ČHMÚ renames it', async (name, currentValues, hourlyValues) => {
    const withRain = (hour: Record<string, unknown>) => ({ ...hour, prec: 0, snow: 0 })
    const { value, hours } = await forecast(() => pointService((hour) => ({ ...(name === 'cloudsTot' ? withRain(hour) : hour), [name]: undefined, renamed: hour[name] })))
    for (const field of currentValues) expect(value[field as keyof typeof value], field).toBeNull()
    for (const field of hourlyValues) expect([...new Set(hours.map((hour) => hour[field as keyof typeof hour]))], field).toEqual([null])
    expect(value.temperature).not.toBeNull()
  })

  it('does not call it rain when it no longer knows about snow', async () => {
    const { hours } = await forecast(() => pointService((hour) => ({ ...hour, prec: 1, snow: undefined })))
    expect([...new Set(hours.map((hour) => hour.weatherCode))]).toEqual([null])
  })

  it('knows nothing about hours in which a value is no number', async () => {
    const { value, hours } = await forecast(() => pointService((hour) => ({ ...hour, cloudsTot: 'zataženo', windSpeed: '', rh2m: NaN })))
    expect([value.cloudCover, value.windSpeed, value.humidity]).toEqual([null, null, null])
    expect([...new Set(hours.map((hour) => hour.windSpeed))]).toEqual([null])
  })

  it('leaves the forecast to the mirror when it is stuck on an old run', async () => {
    vi.setSystemTime(START + 19 * HOUR_MS)
    expect((await forecast(pointService)).usedMirror).toBe(true)
  })
})

describe('while the point service hangs', () => {
  const SERVICE_TIMEOUT_MS = 2200
  const MINUTE_MS = 60_000
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  /** Visitors of different places ask one after another; the mirror always answers after 60 ms. */
  async function world() {
    vi.useFakeTimers({ now: START + 5 * HOUR_MS })
    // The built-in one runs on the real clock.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController()
      setTimeout(() => controller.abort(new DOMException('Timed out.', 'TimeoutError')), ms)
      return controller.signal
    })
    const handler = await freshHandler()
    const state = { hangs: true, asked: 0 }
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (fromMirror(url)) return new Promise((resolve) => setTimeout(() => resolve(Response.json(churanov.mirror)), 60))
      state.asked += 1
      if (!state.hangs) return pointService()
      return new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)))
    })
    let place = 0
    const visit = async () => {
      const { value, tookMs } = await onFakeClock(runLegacyJson(handler, { lat: String(49 + (place += 1) / 10), lon: '14.4' }))
      return { tookMs, fromService: (value as { forecastLength: number }).forecastLength === 72 }
    }
    return { state, visit }
  }

  it('lets only the first visitor wait for it', async () => {
    const { state, visit } = await world()
    expect((await visit()).tookMs).toBeGreaterThanOrEqual(SERVICE_TIMEOUT_MS)
    for (let visitor = 0; visitor < 3; visitor += 1) expect((await visit()).tookMs).toBeLessThan(200)
    expect(state.asked).toBe(1)
  })

  it('tries it again behind the back of a visitor, one request at a time', async () => {
    const { state, visit } = await world()
    await visit()
    vi.setSystemTime(Date.now() + 5 * MINUTE_MS)
    expect((await visit()).tookMs).toBeLessThan(200)
    expect((await visit()).tookMs).toBeLessThan(200)
    expect(state.asked).toBe(2)
  })

  it('returns to it as soon as it answers again', async () => {
    const { state, visit } = await world()
    await visit()
    state.hangs = false
    expect((await visit()).fromService).toBe(false)
    vi.setSystemTime(Date.now() + 5 * MINUTE_MS)
    expect(await visit()).toMatchObject({ fromService: false })
    expect(await visit()).toMatchObject({ fromService: true })
  })

  it('does not hold a place it does not know against it', async () => {
    const { state, visit } = await world()
    state.hangs = false
    vi.stubGlobal('fetch', async (url: string) =>
      fromMirror(url) ? Response.json(churanov.mirror) : (state.asked += 1) === 1 ? Response.json({ code: 301 }, { status: 404 }) : pointService(),
    )
    expect((await visit()).fromService).toBe(false)
    expect((await visit()).fromService).toBe(true)
  })
})
