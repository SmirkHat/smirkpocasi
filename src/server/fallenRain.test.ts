import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GREY_INDEX, palettePng } from './radarPicture.testing'
import recorded from './recorded/rain-sum.json'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** The sum of 9:00 came out ten minutes ago. */
const NOW = Date.parse('2026-12-25T09:30:00Z')
const PRAHA = { lat: 50.075, lon: 14.438 }
/** Praha's pixel in the whole picture. */
const COL = 226
const ROW = 238

let level: (endsAt: number) => number | null
const requests = vi.fn()

function endOf(url: string) {
  return Date.parse(url.replace(/^.*\.(\d{4})(\d\d)(\d\d)\.(\d\d)(\d\d)\.60\.png$/, '$1-$2-$3T$4:$5:00Z'))
}

const files = new Map<number, Uint8Array<ArrayBuffer>>()
/** Praha has the level, everything else is dry. */
function picture(value: number) {
  if (!files.has(value)) files.set(value, new Uint8Array(palettePng((col, row) => (col === COL && row === ROW ? value : 0))))
  return files.get(value)!
}

async function server() {
  vi.resetModules()
  return import('./fallenRain')
}

const hour = (offset: number) => Date.parse('2026-12-25T09:00:00Z') + offset * HOUR
const askedHours = () => requests.mock.calls.map(([url]) => (endOf(url) - hour(0)) / HOUR)

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  requests.mockReset()
  level = () => 0
  // The real one runs on a clock that no test can move.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(new Error('timeout')), ms)
    return controller.signal
  })
  vi.stubGlobal('fetch', async (url: string) => {
    requests(url)
    const value = Date.now() < endOf(url) + 20 * MINUTE ? null : level(endOf(url))
    return value === null ? new Response(null, { status: 404 }) : new Response(picture(value))
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('reads what fell at the place in each of the last 24 hours', async () => {
  level = (endsAt) => (endsAt === hour(0) ? 4 : endsAt === hour(-23) ? 6 : 0)
  const { fallenRainAt } = await server()
  const fallen = (await fallenRainAt(PRAHA.lat, PRAHA.lon))!
  expect(fallen.until).toBe('2026-12-25T09:00:00.000Z')
  expect(fallen.hourlyMm).toEqual([4.6, ...Array(22).fill(0), 1.3])
  expect((await fallenRainAt(49.2, 16.6))!.hourlyMm).toEqual(Array(24).fill(0))
  expect(requests).toHaveBeenCalledTimes(24)
})

it('says which hour is missing, and nothing where the radar does not see', async () => {
  level = (endsAt) => (endsAt === hour(-5) ? null : endsAt === hour(-6) ? GREY_INDEX : 0)
  const { fallenRainAt } = await server()
  const { hourlyMm } = (await fallenRainAt(PRAHA.lat, PRAHA.lon))!
  expect(hourlyMm.flatMap((mm, index) => (mm === null ? [index - 23] : []))).toEqual([-6, -5])

  level = () => GREY_INDEX
  expect(await (await server()).fallenRainAt(PRAHA.lat, PRAHA.lon)).toBeNull()
})

/** A server that takes the request and never answers. */
const hanging = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))

it.each<[string, (signal: AbortSignal) => Response | Promise<Response>]>([
  ['a web page in place of the picture', () => new Response('<html>Údržba</html>')],
  ['an error', () => new Response(null, { status: 503 })],
  ['no answer', hanging],
])('has the other hours when one file is %s, and gets it later', async (_, badAnswer) => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  level = () => 1
  const open = globalThis.fetch
  const isBad = (url: string) => endOf(url) === hour(-5)
  vi.stubGlobal('fetch', async (url: string, { signal }: { signal: AbortSignal }) => {
    if (!isBad(url)) return open(url)
    requests(url)
    return badAnswer(signal)
  })
  const { fallenRainAt, lastHoursOfRain } = await server()
  const loaded = lastHoursOfRain.current()
  loaded.catch(() => undefined)
  await vi.advanceTimersByTimeAsync(9000)
  await loaded
  const missingHours = async () =>
    (await fallenRainAt(PRAHA.lat, PRAHA.lon))!.hourlyMm.flatMap((mm, index) => (mm === null ? [index - 23] : []))
  expect(await missingHours()).toEqual([-5])

  requests.mockClear()
  const minutes = async (count: number) => {
    for (let minute = 0; minute < count; minute += 1) {
      lastHoursOfRain.refreshAhead()
      await vi.advanceTimersByTimeAsync(MINUTE)
    }
  }
  await minutes(20)
  // Often enough to notice, without hammering a file that stays broken.
  expect(askedHours().every((offset) => offset === -5)).toBe(true)
  expect(askedHours().length).toBeGreaterThanOrEqual(3)
  expect(askedHours().length).toBeLessThanOrEqual(5)
  vi.stubGlobal('fetch', open)
  await minutes(6)
  expect(await missingHours()).toEqual([])
})

it('ends with the hour before when the newest file is broken', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const open = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string) => (endOf(url) === hour(0) ? new Response('<html>') : open(url)))
  const { fallenRainAt } = await server()
  expect((await fallenRainAt(PRAHA.lat, PRAHA.lon))!.until).toBe('2026-12-25T08:00:00.000Z')
})

it('downloads one file an hour once it has the last 24', async () => {
  const { fallenRainAt, lastHoursOfRain } = await server()
  await fallenRainAt(PRAHA.lat, PRAHA.lon)
  requests.mockClear()
  level = () => 1
  for (let minute = 1; minute <= 120; minute += 1) {
    await vi.advanceTimersByTimeAsync(MINUTE)
    lastHoursOfRain.refreshAhead()
  }
  await vi.advanceTimersByTimeAsync(0)
  expect(askedHours()).toEqual([1, 2])
  const fallen = (await fallenRainAt(PRAHA.lat, PRAHA.lon))!
  expect(fallen.until).toBe('2026-12-25T11:00:00.000Z')
  expect(fallen.hourlyMm).toEqual([...Array(22).fill(0), 0.14, 0.14])
})

it('keeps the last sums while ČHMÚ is late, and drops them after four hours', async () => {
  const { fallenRainAt } = await server()
  await fallenRainAt(PRAHA.lat, PRAHA.lon)
  level = () => null
  requests.mockClear()
  vi.setSystemTime(hour(3.9))
  expect((await fallenRainAt(PRAHA.lat, PRAHA.lon))!.until).toBe('2026-12-25T09:00:00.000Z')
  vi.setSystemTime(hour(4.1))
  expect(await fallenRainAt(PRAHA.lat, PRAHA.lon)).toBeNull()
})

it('goes on where a slow start stopped', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const open = globalThis.fetch
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => (endOf(url) < hour(-11) ? hanging(signal) : open(url)))
  const { fallenRainAt, lastHoursOfRain } = await server()
  const first = fallenRainAt(PRAHA.lat, PRAHA.lon)
  await vi.advanceTimersByTimeAsync(1000)
  expect(await first).toBeNull()
  await vi.advanceTimersByTimeAsync(6 * MINUTE)
  vi.stubGlobal('fetch', open)
  requests.mockClear()
  lastHoursOfRain.refreshAhead()
  await vi.advanceTimersByTimeAsync(1000)
  expect((await fallenRainAt(PRAHA.lat, PRAHA.lon))!.hourlyMm).toEqual(Array(24).fill(0))
  expect(askedHours().sort((a, b) => b - a)).toEqual(Array.from({ length: 12 }, (_, index) => -12 - index))
})

it('agrees with real gauges in its unit, its hour and its place', async () => {
  const png = new Uint8Array(readFileSync(new URL('./recorded/rain-sum.png', import.meta.url)))
  const until = Date.parse(recorded.until)
  vi.setSystemTime(until + 30 * MINUTE)
  const open = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string) => (endOf(url) === until ? new Response(png) : open(url)))
  const { fallenRainAt } = await server()

  /** Mean difference in millimetres between the gauges and the picture `north` and `east` degrees away from them. */
  async function meanError(gaugeMm: (hours: number[]) => number, north = 0, east = 0) {
    const errors = await Promise.all(
      recorded.gauges.map(async ([lat, lon, ...hours]) => {
        const fallen = (await fallenRainAt(lat + north, lon + east))!
        expect(fallen.until).toBe('2026-12-24T09:00:00.000Z')
        return Math.abs(fallen.hourlyMm.at(-1)! - gaugeMm(hours))
      }),
    )
    return errors.reduce((sum, error) => sum + error, 0) / errors.length
  }

  // The gauges had 0.9 mm on average between 8:00 and 9:00 UTC.
  const error = await meanError(([, own]) => own)
  expect(error).toBeLessThan(0.2)
  expect(await meanError(([before]) => before)).toBeGreaterThan(3 * error)
  expect(await meanError(([, , after]) => after)).toBeGreaterThan(3 * error)
  for (const [north, east] of [[0.2, 0], [-0.2, 0], [0, 0.3], [0, -0.3]]) {
    expect(await meanError(([, own]) => own, north, east)).toBeGreaterThan(1.5 * error)
  }
})
