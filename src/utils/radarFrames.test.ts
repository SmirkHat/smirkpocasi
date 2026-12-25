import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RADAR_CATALOG_PATHS } from '@/config/radar'
import { onFakeClock } from '../server/fakeClock.testing'
import { frameAgeLabel, framesFromCatalog, latestObservationIndex, loadRadar, type RadarFrame } from './radarFrames'
import { CHMI_RADAR_BOUNDS, CHMI_RADAR_IMAGE, CHMI_RADAR_MAP_BOUNDS, locationInChmiRadarCoverage } from './geo'
import { piecesOf, tileRequest, tilesInView, worldPixel } from './radarTiles'

const MINUTE = 60_000
const NOW = Date.parse('2026-12-24T22:19:00Z')
const at = (clock: string) => Date.parse(`2026-12-24T${clock}:00Z`)
const clock = (frame: RadarFrame) => new Date(frame.timeMs).toISOString().slice(11, 16)

const tiles = (past: string[], nowcast: string[] = []) => {
  const list = (times: string[]) => times.map((time) => ({ time: at(time) / 1000, path: `/v2/radar/${at(time) / 1000}` }))
  return { host: 'https://tiles.test', radar: { past: list(past), nowcast: list(nowcast) } }
}
const chmi = (past: string[], nowcast: string[] = []) => ({
  frames: [
    ...past.map((time) => ({ id: `h-${time}`, type: 'history', time: new Date(at(time)).toISOString(), url: `/api/x?file=${time}` })),
    ...nowcast.map((time) => ({ id: `f-${time}`, type: 'nowcast', time: new Date(at(time)).toISOString(), url: `/api/x?file=${time}` })),
  ],
})

let answers: Record<string, unknown>
let storage: Map<string, string>

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
  storage = new Map()
  answers = {}
  vi.stubGlobal('window', {})
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const answer = answers[url.split('/').at(-1)!.split('?')[0]]
    return answer ? Response.json(answer) : new Response('', { status: 502 })
  }))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('frames', () => {
  it('drops a forecast for a time that has been measured since', () => {
    const frames = framesFromCatalog('librewxr', tiles(['22:00', '22:10'], ['22:10', '22:20']))
    expect(frames.map((frame) => `${clock(frame)} ${frame.kind}`)).toEqual(['22:00 history', '22:10 history', '22:20 nowcast'])
    expect(latestObservationIndex(frames)).toBe(1)
  })

  it('plays ČHMÚ in even steps, counted back from the newest measurement', () => {
    const frames = framesFromCatalog('chmi', chmi(['21:50', '21:55', '22:00', '22:05', '22:10', '22:15'], ['22:15', '22:25', '22:35']))
    expect(frames.map(clock)).toEqual(['21:55', '22:05', '22:15', '22:25', '22:35'])
  })

  it('asks for a measurement and for each forecast run under different addresses', () => {
    const [forecast] = framesFromCatalog('librewxr', tiles(['22:10'], ['22:20'])).slice(-1)
    const [newerRun] = framesFromCatalog('librewxr', tiles(['22:10'], ['22:20', '22:30'])).slice(-2)
    const [measured] = framesFromCatalog('librewxr', tiles(['22:20'])).slice(-1)
    const urls = [forecast, newerRun, measured].map((frame) => tileRequest(frame, 7, 69, 43).url)
    expect(new Set(urls).size).toBe(3)
    expect(new Set(urls.map((url) => url.split('?')[0])).size).toBe(1)
    expect(new Set([forecast, newerRun, measured].map((frame) => frame.id)).size).toBe(3)
  })
})

describe('time labels', () => {
  const frame = (time: string, kind: RadarFrame['kind'], extrapolated = false) => ({ timeMs: at(time), kind, extrapolated }) as RadarFrame

  it('count from the clock, not from the newest picture', () => {
    expect(frameAgeLabel(frame('22:10', 'history'), NOW)).toBe('před 9 min')
    expect(frameAgeLabel(frame('22:19', 'history'), NOW)).toBe('teď')
    expect(frameAgeLabel(frame('22:30', 'nowcast'), NOW)).toBe('výhled za 11 min')
    expect(frameAgeLabel(frame('22:30', 'nowcast', true), NOW)).toBe('odhad za 11 min')
  })

  it('never calls a forecast a measurement, even for a moment that has passed', () => {
    expect(frameAgeLabel(frame('22:15', 'nowcast'), NOW)).toBe('výhled na teď')
  })
})

describe('choosing a radar that works', () => {
  it('uses the chosen one while it is current', async () => {
    answers = { librewxr: tiles(['22:10']), 'chmi-radar': chmi(['22:15']) }
    expect((await loadRadar(['librewxr', 'chmi']))?.source).toBe('librewxr')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('moves on when it is down or stopped sending pictures', async () => {
    answers = { 'chmi-radar': chmi(['22:15']) }
    expect((await loadRadar(['librewxr', 'chmi']))?.source).toBe('chmi')
    answers = { librewxr: tiles(['21:30']), 'chmi-radar': chmi(['22:15']) }
    expect((await loadRadar(['librewxr', 'chmi']))?.source).toBe('chmi')
  })

  it.each([
    ['the list that the HTML asked for never comes', () => new Promise<Response>(() => undefined)],
    ['the list stops in the middle', async () => ({ ok: true, json: () => new Promise(() => undefined) }) as Response],
  ])('takes the next radar after eight seconds when %s', async (_name, answer) => {
    vi.useFakeTimers({ now: NOW })
    vi.stubGlobal('window', { __prefetch: { radar: { url: RADAR_CATALOG_PATHS.librewxr, response: answer(), at: NOW } } })
    answers = { 'chmi-radar': chmi(['22:15']) }
    const { value, tookMs } = await onFakeClock(loadRadar(['librewxr', 'chmi']))
    vi.useRealTimers()
    expect(value?.source).toBe('chmi')
    expect(tookMs).toBeLessThanOrEqual(8050)
  })

  it('returns old pictures only when nothing newer exists anywhere', async () => {
    answers = { librewxr: tiles(['21:30']), rainviewer: tiles(['20:00']) }
    expect((await loadRadar(['librewxr', 'chmi', 'rainviewer']))?.source).toBe('librewxr')
    answers = {}
    storage.clear()
    expect(await loadRadar(['librewxr', 'chmi', 'rainviewer'])).toBeNull()
  })

  it('keeps the last list through a short outage, but not after half an hour', async () => {
    answers = { librewxr: tiles(['22:10']) }
    await loadRadar(['librewxr'])
    answers = {}
    vi.mocked(Date.now).mockReturnValue(NOW + 10 * MINUTE)
    expect((await loadRadar(['librewxr']))?.frames).toHaveLength(1)
    vi.mocked(Date.now).mockReturnValue(NOW + 25 * MINUTE)
    expect(await loadRadar(['librewxr'])).toBeNull()
  })

  it('works with blocked storage', async () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } })
    answers = { librewxr: tiles(['22:10']) }
    expect((await loadRadar(['librewxr']))?.source).toBe('librewxr')
  })
})

const PRAHA = { lat: 50.075, lon: 14.438 }

describe('tiles in view', () => {
  it('are the ones a phone shows around Praha', () => {
    expect(tilesInView(PRAHA, 9, 390, 772)).toEqual({ zoom: 7, x: 68, y: 42, columns: 2, rows: 2 })
    expect(tilesInView(PRAHA, 12, 390, 772)).toEqual({ zoom: 7, x: 69, y: 43, columns: 1, rows: 1 })
  })

  it('come from the level of the map when it is zoomed out', () => {
    expect(tilesInView(PRAHA, 5, 1280, 800)).toMatchObject({ zoom: 5, columns: 6, rows: 4 })
  })
})

describe('moved frames', () => {
  const block = { zoom: 7, x: 68, y: 42, columns: 2, rows: 2 }
  const last = { source: 'rainviewer', kind: 'history', host: 'https://tiles.test', path: '/v2/radar/abc' } as RadarFrame
  const overlap = (start: number) => Math.max(0, Math.min(512, start + 256) - Math.max(0, start))
  const covered = (pieces: { left: number; top: number }[]) =>
    pieces.reduce((area, { left, top }) => area + overlap(left) * overlap(top), 0)

  it('need only the tiles in view while they stand still', () => {
    const pieces = piecesOf(last, block, PRAHA)
    expect(pieces.map(({ left, top }) => [left, top])).toEqual([[0, 0], [256, 0], [0, 256], [256, 256]])
    expect(pieces[3]).toMatchObject({ url: 'https://tiles.test/v2/radar/abc/256/7/69/43/2/1_1.png', encoding: 'universalBlue' })
  })

  it.each([[0.5, 0.9], [-0.5, -0.9], [0.4, 0], [3, -5]])('are complete after moving by %s° and %s°', (shiftLat, shiftLon) => {
    const pieces = piecesOf({ ...last, shiftLat, shiftLon }, block, PRAHA)
    expect(covered(pieces)).toBe(512 * 512)
    expect(pieces.every(({ left, top }) => overlap(left) * overlap(top) > 0)).toBe(true)
  })

  it('bring rain in from the side it comes from', () => {
    // Half a degree of longitude is 0.5 / 360 * 256 * 2^7 = 46 px.
    const eastward = piecesOf({ ...last, shiftLat: 0, shiftLon: 0.5 }, { ...block, y: 43, rows: 1 }, PRAHA)
    expect(eastward.map(({ url, left }) => [url.split('/')[8], left])).toEqual([['67', -210], ['68', 46], ['69', 302]])
  })
})

describe('ČHMÚ coverage', () => {
  it('ends where the map does, not where the picture with its side views ends', () => {
    expect(locationInChmiRadarCoverage(PRAHA)).toBe(true)
    expect(locationInChmiRadarCoverage({ lat: 49.056, lon: 20.298 })).toBe(false)
    expect(locationInChmiRadarCoverage({ lat: 51.76, lon: 14.33 })).toBe(false)
  })

  it('puts the map into the picture at one scale in both directions', () => {
    const corner = ({ latMax, lonMin }) => worldPixel({ lat: latMax, lon: lonMin }, 7)
    const opposite = ({ latMin, lonMax }) => worldPixel({ lat: latMin, lon: lonMax }, 7)
    const [image, map] = [CHMI_RADAR_BOUNDS, CHMI_RADAR_MAP_BOUNDS].map((bounds) => [corner(bounds), opposite(bounds)])
    const scale = 680 / (image[1].x - image[0].x)
    expect((map[1].x - map[0].x) * scale).toBeCloseTo(CHMI_RADAR_IMAGE.width, 0)
    expect((map[1].y - map[0].y) * scale).toBeCloseTo(CHMI_RADAR_IMAGE.height, 0)
    expect((map[0].y - image[0].y) * scale).toBeCloseTo(CHMI_RADAR_IMAGE.top, 0)
  })
})
