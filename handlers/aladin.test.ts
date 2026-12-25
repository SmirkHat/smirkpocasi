import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeAladin } from '../src/api/normalizers/aladin'
import { runLegacyJson } from '../src/server/runLegacyHandler'
import { extractForecastSeries } from '../src/utils/forecastSeries'
import { buildMergedForecastDays } from '../src/utils/hourlyForecast'
import handler from './aladin'
import churanov from './fixtures/aladin-churanov.json'

afterEach(() => vi.unstubAllGlobals())

// Recorded for Praha on 24 December 2026 from 21:00 on. MET Norway said 275, 256 and 261°, fifteen other sources 208 to 290°.
const RECORDED = {
  forecastTimeIso: '2026-12-24 21:00:00',
  forecastLength: 3,
  weatherIconNames: [],
  parameterValues: { TEMPERATURE: [5, 5, 5], WIND_SPEED: [3.4, 3.1, 2.8], WIND_DIRECTION: [85.07996, 92.49026, 285.5] },
}

it('says where the wind comes from, now and in every hour of the forecast', async () => {
  vi.stubGlobal('fetch', async () => Response.json(RECORDED))
  const answer = (await runLegacyJson(handler as any, { lat: '50.075', lon: '14.438' })) as typeof RECORDED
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
  const value = normalizeAladin(await runLegacyJson(handler as any, { lat: '49.068', lon: '13.615' }), START + 5 * HOUR_MS)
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

  it('leaves the forecast to the mirror when it is stuck on an old run', async () => {
    vi.setSystemTime(START + 19 * HOUR_MS)
    expect((await forecast(pointService)).usedMirror).toBe(true)
  })
})
