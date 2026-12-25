import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onFakeClock } from '../src/server/fakeClock.testing'
import { MIDNIGHT, PRAHA, chmiMap, chmiOpenData, upstreams } from '../src/server/upstreams.testing'
import './home'

const MINUTE = 60_000
const START = MIDNIGHT + (10 * 60 + 2) * MINUTE

const epoch = (minutesAgo: number) => Math.floor((Date.now() - minutesAgo * MINUTE) / 1000)
/** Weatherbit measured 20 °C before the outage, while everybody else said 5. It is kept for six hours to save its quota. */
const weatherbit = (url: string) =>
  Response.json({ data: url.includes('/current') ? [{ ts: epoch(5), temp: 20, rh: 50, wind_spd: 2, slp: 1015, clouds: 50 }] : [] })

let isDown: boolean
let isHanging: boolean
/** Open-Meteo and ČHMÚ still answer, but with what they had at this time. */
let stoppedAt: number | null
let ask: (query?: object) => Promise<{ status: number; body: any; cacheControl?: string }>

beforeEach(async () => {
  vi.stubEnv('ENABLE_API_KEY_PROVIDERS', 'true')
  vi.stubEnv('WEATHERBIT_KEY', 'test')
  vi.useFakeTimers({ now: START })
  isDown = false
  isHanging = false
  stoppedAt = null
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = String(input)
    if (isDown) return new Response('', { status: 503 })
    if (isHanging) return new Promise<Response>(() => undefined)
    if (url.includes('api.weatherbit.io')) return weatherbit(url)
    const hasStopped = stoppedAt !== null && /open-meteo\.com|chmi\.cz/.test(url)
    const now = hasStopped ? stoppedAt! : Date.now()
    return upstreams({ now, chmiMap: chmiMap(now, 22, 5), chmiOpenData: () => chmiOpenData(now, 32, 5) })(url)
  })
  vi.resetModules()
  const { default: handler } = await import('./home')
  ask = async (query = {}) => {
    const headers: Record<string, string> = {}
    const { value } = await onFakeClock(new Promise<{ status: number; body: any }>((resolve, reject) => {
      let status = 200
      const res = {
        setHeader: (name: string, text: string) => (headers[name] = text),
        status: (code: number) => ((status = code), res),
        json: (body: unknown) => resolve({ status, body }),
      }
      Promise.resolve(handler({ method: 'GET', query: { ...PRAHA, view: 'compact', ...query } }, res)).catch(reject)
    }))
    return { ...value, cacheControl: headers['Cache-Control'] }
  }
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const ageMinutes = (body: any) => (Date.now() - Date.parse(body.updatedAt)) / MINUTE

describe('/api/home while every source is down', () => {
  it('says how old the last copies in memory are, and lets no cache keep them', async () => {
    const healthy = await ask()
    expect(ageMinutes(healthy.body)).toBeLessThan(0.1)
    expect(healthy.body.stale).toBeUndefined()

    isDown = true
    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    const { status, body, cacheControl } = await ask()
    expect(status).toBe(200)
    expect(body.consensus.consensus.temperature).toBeLessThan(7)
    expect(ageMinutes(body)).toBeGreaterThan(9)
    expect(body.stale).toBe(true)
    expect(cacheControl).toBe('no-store')
  })

  it('does not take three days old weather and air for the current ones from services that stopped', async () => {
    expect((await ask()).body.aqi.attribution).toBe('Data: ČHMÚ + Open-Meteo CAMS')
    stoppedAt = Date.now()
    await vi.advanceTimersByTimeAsync(3 * 24 * 60 * MINUTE)
    const { status, body } = await ask()
    expect(status).toBe(200)
    expect(body.weather).toBeNull()
    const used = body.consensus.sources.filter((source: any) => source.status === 'ok').map((source: any) => source.id)
    expect(used).toEqual(['yr', 'weatherbit'])
    expect(body.aqi.attribution).toBe('Data: Open-Meteo CAMS')
  })

  it('says so after five seconds when nothing answers at all', async () => {
    isHanging = true
    const startedAt = Date.now()
    expect(await ask()).toMatchObject({ status: 502 })
    expect(Date.now() - startedAt).toBeLessThanOrEqual(5100)
  })

  it.each([70, 180, 330])('does not call one old temperature the current one after %i minutes', async (minutes) => {
    await ask()
    isDown = true
    await vi.advanceTimersByTimeAsync(minutes * MINUTE)
    expect(await ask()).toMatchObject({ status: 502 })
  })
})
