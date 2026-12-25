import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inversionLine } from '../utils/inversionLine'
import { snowLine } from '../utils/snowLine'
import { mountainReport } from './mountains'

const PEC = { lat: 50.694, lon: 15.733, elevation: 769 }

describe('hints and avalanches', () => {
  const MINUTE = 60_000
  const JICIN = { lat: 50.437, lon: 15.352, elevation: 290 }
  const LUCNI = { id: 'H1LUCB01', lat: 50.7347, lon: 15.6972, elevation: 1413 }
  const PRADED = { id: 'O1PRAD01', lat: 50.083, lon: 17.231, elevation: 1490 }
  const CHURANOV = { id: 'C1CHUR01', lat: 49.068, lon: 13.615, elevation: 1118 }
  const until = (time: string, level: number) => ({ level, publishedAt: '2026-12-27T06:43:00Z', validUntil: time, text: 'Text.' })
  const IN_FORCE = '2026-12-29T06:43:00Z'
  type Known = Record<string, ReturnType<typeof until>>

  /** Clouds and frost at the place, sun and 45 cm of new snow on the mountain. */
  function shown(place: typeof PEC, mountain: typeof LUCNI, bulletins: Known | null, date = '2026-12-28', at = `${date}T10:30:00Z`) {
    const now = Date.parse(`${date}T10:30:00Z`)
    const newest = now - 20 * MINUTE
    const hour = (seconds: number) => new Map(Array.from({ length: 6 }, (_, step) => [newest - step * 10 * MINUTE, seconds]))
    const measuredAt = Date.parse(`${date}T06:00:00Z`)
    const file = (cm: number, time: number) => new Map([[mountain.id, { value: cm, time: new Date(time).toISOString() }]])
    const report = mountainReport(
      {
        now,
        stations: [{ id: 'LOW', ...place }, mountain],
        bulletins: bulletins ?? {},
        snow: { measuredAt, today: file(140, measuredAt), before: file(95, measuredAt - 24 * 60 * MINUTE) },
        sun: { newest, stations: new Map([['LOW', hour(0)], [mountain.id, hour(600)]]) },
        temperatures: new Map([[mountain.id, { value: 1, time: new Date(newest).toISOString() }]]),
      },
      place,
      { temperature: -2, weatherCode: 3, sunrise: 475, sunset: 965 },
    )
    return {
      avalanche: report?.avalanche?.level ?? null,
      sun: inversionLine(report?.sun, Date.parse(at))?.text ?? null,
      snow: snowLine(report?.snow, Date.parse(at))?.text ?? null,
    }
  }
  const SILENT = { avalanche: null, sun: null, snow: null }

  it('offers sun and new snow while a valid bulletin says that the danger is low', () => {
    expect(shown(JICIN, LUCNI, { 'CZ-04': until(IN_FORCE, 2) })).toEqual({
      avalanche: null, sun: 'Dole je zataženo, na Luční boudě svítí slunce.', snow: 'Na Luční boudě přibylo 45 cm sněhu, leží 140 cm.',
    })
  })

  it('offers nothing in the range from level 3 on, and in the mountains only the level', () => {
    expect(shown(JICIN, LUCNI, { 'CZ-04': until(IN_FORCE, 4) })).toEqual(SILENT)
    expect(shown({ ...PEC, elevation: 900 }, LUCNI, { 'CZ-04': until(IN_FORCE, 3) })).toEqual({ avalanche: 3, sun: null, snow: null })
  })

  it('takes a missing, expired or unrated bulletin for danger, not for safety', () => {
    expect(shown(JICIN, LUCNI, null)).toEqual(SILENT)
    expect(shown(JICIN, LUCNI, { 'CZ-04': until('2026-12-28T06:43:00Z', 1) })).toEqual(SILENT)
    // In a season with little snow the bulletin gives no level, once under 40 cm of new snow carried by the wind.
    expect(shown(JICIN, LUCNI, { 'CZ-04': until(IN_FORCE, 0) })).toEqual(SILENT)
    // Low danger in one range says nothing about the other.
    expect(shown({ lat: 49.95, lon: 16.97, elevation: 315 }, PRADED, { 'CZ-04': until(IN_FORCE, 1) })).toEqual(SILENT)
  })

  it('keeps silent about these ranges in October too, when nobody publishes bulletins', () => {
    expect(shown(JICIN, LUCNI, null, '2026-10-20')).toMatchObject({ sun: null })
  })

  it('goes on offering mountains without avalanche bulletins', () => {
    const strakonice = { lat: 49.261, lon: 13.902, elevation: 393 }
    expect(shown(strakonice, CHURANOV, null)).toEqual({
      avalanche: null, sun: 'Dole je zataženo, na Churáňově svítí slunce.', snow: 'Na Churáňově přibylo 45 cm sněhu, leží 140 cm.',
    })
  })

  it('takes the hint off an open page when the bulletin behind it ends', () => {
    const ending = { 'CZ-04': until('2026-12-28T10:50:00Z', 1) }
    expect(shown(JICIN, LUCNI, ending).snow).not.toBeNull()
    expect(shown(JICIN, LUCNI, ending, '2026-12-28', '2026-12-28T10:51:00Z')).toEqual(SILENT)
  })

  it('uses the same wide border as the avalanche line, so Harrachov belongs to Krkonoše', () => {
    const harrachov = { id: 'P2HARR01', lat: 50.7817, lon: 15.42, elevation: 675 }
    expect(shown({ lat: 50.6, lon: 15.334, elevation: 465 }, harrachov, null)).toEqual(SILENT)
  })
})

describe('the mountains on a bad day', () => {
  const START = Date.parse('2026-12-24T10:58:00Z')
  let asked: string[] = []
  let answer: (path: string) => Response

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers({ now: START })
    asked = []
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url.replace(/^.*(klima|bulletins)\//, ''))
      return answer(url)
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('keeps the page silent and unharmed when everything fails or hangs', async () => {
    for (const broken of [() => new Response('<html>', { status: 200 }), () => new Response(null, { status: 503 }), () => new Promise(() => undefined) as never]) {
      vi.resetModules()
      answer = broken
      const { mountainFiles, mountainReport } = await import('./mountains')
      const pending = mountainFiles(START)
      await vi.advanceTimersByTimeAsync(300)
      expect(mountainReport(await pending, PEC, { temperature: 1, weatherCode: 3, sunrise: 480, sunset: 965 })).toBeNull()
    }
  })

  it('asks nobody in summer', async () => {
    const { keepMountainsFresh, mountainFiles } = await import('./mountains')
    const july = Date.parse('2026-07-10T10:00:00Z')
    keepMountainsFresh(july)
    expect(await mountainFiles(july)).toBeNull()
    expect(asked).toEqual([])
  })
})
