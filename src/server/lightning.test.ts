import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lightning } from '../config/lightning'
import { onFakeClock } from './fakeClock.testing'
import { rgbaPng } from './radarPicture.testing'

const MINUTE = 60_000
const NOW = Date.parse('2026-07-17T18:28:00Z')
const SIZE = { width: 417, height: 160 }
const ONE_FLASH = [254, 249, 189, 255]
const TWENTY_FLASHES = [177, 1, 38, 255]
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16)

/** A lit square of 5 x 5 pixels around each point. */
const picture = (points: { col: number; row: number; color?: number[] }[]) =>
  rgbaPng((col, row) => points.find((point) => Math.abs(point.col - col) <= 2 && Math.abs(point.row - row) <= 2)?.color ?? (points.some((point) => Math.abs(point.col - col) <= 2 && Math.abs(point.row - row) <= 2) ? ONE_FLASH : [0, 0, 0, 0]), SIZE)

const STORM = picture([{ col: 130, row: 70 }])
const DARK = picture([])

let asked: string[]
let running: number
let mostRunning: number
/** Pictures appear 10.5 minutes after their start; a request for a later one gets the last there is. */
let newestThere: () => number
let answer: (startMs: number) => Buffer | null
let delayMs: (startMs: number) => number
let lightning: { current: () => Promise<Lightning> }

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers({ now: NOW })
  asked = []
  running = 0
  mostRunning = 0
  newestThere = () => Math.floor((Date.now() - 10.5 * MINUTE) / (5 * MINUTE)) * 5 * MINUTE
  answer = () => STORM
  delayMs = () => 300
  vi.stubGlobal('fetch', async (url: string) => {
    const time = new URL(url).searchParams.get('time')!
    const wanted = Date.parse(time)
    asked.push(clock(wanted))
    running += 1
    mostRunning = Math.max(mostRunning, running)
    await new Promise((resolve) => setTimeout(resolve, delayMs(wanted)))
    running -= 1
    const sent = Math.min(wanted, newestThere())
    const xml = new Response('<ServiceExceptionReport/>', { headers: { 'content-type': 'text/xml;charset=UTF-8' } })
    if (wanted - sent > 5 * MINUTE) return xml
    const body = answer(sent)
    if (!body) return new Response('', { status: 500 })
    // It compares texts: a time with milliseconds that it has gets no remark, the same time without them does.
    const sentTime = new Date(sent).toISOString()
    const remark = time === sentTime ? {} : { warning: `99 Nearest value used: time=${sentTime} ISO8601 (mtg_fd:li_afa)` }
    return new Response(new Uint8Array(body), { headers: { 'content-type': 'image/png', ...remark } })
  })
  lightning = (await import('./lightning')).lightning
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const load = async () => (await onFakeClock(lightning.current())).value

describe('loading lightning pictures', () => {
  it('keeps an hour of pictures under the time the server really sent', async () => {
    const { newestMs, pictures } = await load()
    expect(clock(newestMs)).toBe('18:15')
    expect(pictures.map(({ startMs }) => clock(startMs))).toEqual(
      ['17:20', '17:25', '17:30', '17:35', '17:40', '17:45', '17:50', '17:55', '18:00', '18:05', '18:10', '18:15'],
    )
    expect(asked).toHaveLength(12)
    expect(mostRunning).toBeLessThanOrEqual(4)
  })

  it('does not file an older picture under a newer time', async () => {
    newestThere = () => Date.parse('2026-07-17T18:10:00Z')
    const { newestMs, pictures } = await load()
    expect(clock(newestMs)).toBe('18:10')
    expect(new Set(pictures.map(({ startMs }) => startMs)).size).toBe(12)
  })

  it('asks for nothing twice: one picture per five minutes, whoever looks', async () => {
    await load()
    asked = []
    for (let minute = 0; minute < 20; minute += 1) {
      await vi.advanceTimersByTimeAsync(MINUTE)
      await Promise.all([load(), load(), load()])
    }
    expect(asked.length).toBeLessThanOrEqual(5)
  })

  it('looks further back when the source is late, and gives up after half an hour', async () => {
    newestThere = () => Date.parse('2026-07-17T18:05:00Z')
    expect(clock((await load()).newestMs)).toBe('18:05')
    vi.resetModules()
    lightning = (await import('./lightning')).lightning
    newestThere = () => Date.parse('2026-07-17T17:50:00Z')
    await expect(load()).rejects.toThrow('half hour')
  })

  it('fills a gap at the next chance instead of losing the hour', async () => {
    const broken = Date.parse('2026-07-17T18:00:00Z')
    answer = (startMs) => (startMs === broken ? null : STORM)
    const withGap = await load()
    expect(withGap.pictures).toHaveLength(11)
    expect(withGap.gaps).toEqual([broken])
    answer = () => STORM
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    await load()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect((await load()).pictures.map(({ startMs }) => startMs)).toContain(broken)
  })

  it('answers with the newest picture when the rest is slow, and names the rest as missing until it is there', async () => {
    delayMs = (startMs) => (clock(startMs) === '18:15' ? 300 : 5000)
    const { value, tookMs } = await onFakeClock(lightning.current())
    expect(tookMs).toBeLessThan(5000)
    expect(value.pictures.map(({ startMs }) => clock(startMs))).toEqual(['18:15'])
    expect(value.gaps).toHaveLength(11)
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    await load()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect((await load()).gaps).toEqual([])
  })

  it('leaves out pictures without a flash but says how far it has looked', async () => {
    answer = () => DARK
    const { newestMs, pictures, gaps } = await load()
    expect(clock(newestMs)).toBe('18:15')
    expect(pictures).toEqual([])
    expect(gaps).toEqual([])
  })

  it('refuses a picture in other colours instead of drawing it wrong', async () => {
    answer = () => picture([{ col: 130, row: 70, color: [0, 120, 255, 255] }])
    await expect(load()).rejects.toThrow('colours')
  })
})

describe('reading a picture', () => {
  it('puts one flash into the middle of the area it lit', async () => {
    const { readPicture } = await import('./lightning')
    const flashes = readPicture(picture([{ col: 130, row: 70 }]))
    expect(flashes).toHaveLength(1)
    // Pixel 130/70 is 14.415° E, 49.985° N as the satellite sees it.
    expect(flashes[0][0]).toBeCloseTo(49.86, 1)
    expect(flashes[0][1]).toBeCloseTo(14.35, 1)
  })

  it('tells two storms apart and starts with the stronger one', async () => {
    const { readPicture } = await import('./lightning')
    const flashes = readPicture(picture([{ col: 100, row: 70 }, { col: 200, row: 40, color: TWENTY_FLASHES }]))
    expect(flashes).toHaveLength(2)
    expect(flashes[0][1]).toBeGreaterThan(flashes[1][1])
  })

  it('moves what the satellite sees at the cloud top down to the ground', async () => {
    const { groundUnder } = await import('./lightning')
    const [lat, lon] = groundUnder(50.075, 14.438)
    const north = (50.075 - lat) * 111.3
    const east = (14.438 - lon) * 111.3 * Math.cos((50 * Math.PI) / 180)
    expect(Math.hypot(north, east)).toBeGreaterThan(13)
    expect(Math.hypot(north, east)).toBeLessThan(15.5)
    // Away from the satellite, which stands in the south-south-west.
    expect((Math.atan2(east, north) * 180) / Math.PI).toBeCloseTo(18.6, 0)
  })
})

describe('a recorded storm, 17 July 2026 at 18:15 UTC (contains modified EUMETSAT Meteosat data 2026)', () => {
  /** Middles of the largest areas above 50 dBZ in the OPERA radar composite of 18:20 UTC. */
  const STRONGEST_ECHOES = [[49.78, 15.85], [48.3, 18.43], [50.52, 18.63], [51.9, 15.3], [49.74, 10.79], [48.91, 17.92], [49.53, 15.73]]
  const kmBetween = ([lat, lon]: number[], [otherLat, otherLon]: number[]) =>
    Math.hypot((lat - otherLat) * 111.3, (lon - otherLon) * 111.3 * Math.cos((lat * Math.PI) / 180))

  it('has a flash at every one of the strongest radar echoes', async () => {
    const { readPicture } = await import('./lightning')
    const flashes = readPicture(readFileSync(new URL('./testdata/lightning-20260717T1815Z.png', import.meta.url)))
    expect(flashes.length).toBeGreaterThan(50)
    for (const echo of STRONGEST_ECHOES) {
      expect(Math.min(...flashes.map((flash) => kmBetween(flash, echo)))).toBeLessThan(8)
    }
  })
})
