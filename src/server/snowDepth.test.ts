import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SafeUntil } from './mountains'
import { snowNear } from './snowDepth'

const at = (time: string) => Date.parse(`2026-12-24T${time}:00Z`)
const STATIONS = [
  { id: 'C1CHUR01', lat: 49.068, lon: 13.615, elevation: 1117.8 },
  { id: 'C1KHUT01', lat: 48.986, lon: 13.772, elevation: 997 },
  { id: 'C4ROKY01', lat: 49.015, lon: 13.418, elevation: 1098 },
  { id: 'H1LUCB01', lat: 50.735, lon: 15.698, elevation: 1413 },
  { id: 'H1PECS01', lat: 50.692, lon: 15.729, elevation: 816 },
  { id: 'C1STRK01', lat: 49.261, lon: 13.902, elevation: 393 },
]
const STRAKONICE = { lat: 49.261, lon: 13.902, elevation: 393 }
const PEC = { lat: 50.694, lon: 15.733, elevation: 769 }
const file = (values: Record<string, number>, time = '2026-12-24T06:00:00Z') => new Map(Object.entries(values).map(([id, value]) => [id, { value, time }]))

describe('snow around a place', () => {
  const depths = (today: Record<string, number>, before: Record<string, number> | null = null) => ({ measuredAt: at('06:00'), today: file(today), before: before && file(before, '2026-12-23T06:00:00Z') })

  const near = (place: typeof PEC, stations: typeof STATIONS, snow: ReturnType<typeof depths>, safeUntil: SafeUntil = () => Infinity) => snowNear(place, stations, snow, safeUntil)

  it('offers the closest places with enough snow, and what changed since yesterday', () => {
    const report = near(STRAKONICE, STATIONS, depths({ C1CHUR01: 30, C1KHUT01: 15, H1LUCB01: 65 }, { C1CHUR01: 22, C1KHUT01: 15 }))
    expect(report).toMatchObject({ isHere: false, measuredAt: '2026-12-24T06:00:00.000Z' })
    expect(report?.stations.map(({ where, cm, change, distanceKm }) => [where, cm, change, distanceKm])).toEqual([
      ['na Churáňově', 30, 8, 30],
      ['v Kubově Huti', 15, 0, 32],
    ])
  })

  it('lets a station speak for a place only when it is close and about as high', () => {
    const today = depths({ H1PECS01: 28, H1LUCB01: 65 })
    expect(near(PEC, STATIONS, today)).toMatchObject({ isHere: true, stations: [{ name: 'Pec pod Sněžkou' }, { name: 'Luční bouda' }] })
    expect(near({ ...PEC, elevation: 1200 }, STATIONS, today)?.isHere).toBe(false)
  })

  it('leaves out places that are not known to be safe, and lasts as long as the shortest knowledge', () => {
    const today = depths({ H1PECS01: 28, H1LUCB01: 65 })
    const until = (pec: number | null, lucni: number | null) => near(PEC, STATIONS, today, ({ id }) => (id === 'H1PECS01' ? pec : lucni))
    expect(until(Infinity, null)).toMatchObject({ safeUntil: null, stations: [{ name: 'Pec pod Sněžkou' }] })
    expect(until(at('20:00'), at('18:00'))?.safeUntil).toBe('2026-12-24T18:00:00.000Z')
    expect(until(null, null)).toBeNull()
  })

  it('never sends anybody into a closed part of the national park', () => {
    expect(near(STRAKONICE, STATIONS, depths({ C4ROKY01: 76 }))).toBeNull()
  })

  it('does not take readings of another day for the snow of this morning', () => {
    const fresh = depths({ C1CHUR01: 30 }, { C1CHUR01: 22 })
    expect(near(STRAKONICE, STATIONS, { ...fresh, today: file({ C1CHUR01: 30 }, '2026-12-21T06:00:00Z') })).toBeNull()
    expect(near(STRAKONICE, STATIONS, { ...fresh, before: file({ C1CHUR01: 22 }, '2026-12-21T06:00:00Z') })?.stations[0]).toMatchObject({ cm: 30, change: null })
  })

  it('says nothing without snow or when the mountains are far', () => {
    expect(near(STRAKONICE, STATIONS, depths({ C1CHUR01: 6 }))).toBeNull()
    expect(near({ lat: 49.195, lon: 16.607, elevation: 227 }, STATIONS, depths({ C1CHUR01: 80 }))).toBeNull()
  })
})

describe('the daily snow file', () => {
  const START = Date.parse('2026-12-24T10:58:00Z')
  const features = (value: number, time: number) => Response.json({
    features: Array.from({ length: 120 }, (_, index) => ({ properties: { id: `S${index}`, value: String(value).replace('.', ','), lastMeasurement: new Date(time).toISOString() } })),
  })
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
  const timeIn = (url: string) => Date.parse(url.replace(/^.*\/(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3T$4:$5:00Z'))
  const nothing = () => new Response(null, { status: 204 })

  it('shows yesterday’s snow until the file of the day is there, without loading it again', async () => {
    let isOut = false
    answer = (url) => (url.includes('1224') && !isOut ? nothing() : features(url.includes('1224') ? 30 : 22, timeIn(url)))
    const { snowDepths } = await import('./snowDepth')
    vi.setSystemTime(Date.parse('2026-12-24T05:00:00Z'))
    expect((await snowDepths.current())?.measuredAt).toBe(Date.parse('2026-12-23T06:00:00Z'))
    expect(asked).toEqual(['dly/SCE/202612240000', 'dly/SCE/202612230000', 'dly/SCE/202612220000'])

    vi.setSystemTime(Date.parse('2026-12-24T07:35:00Z'))
    await snowDepths.current()
    expect(asked.slice(3)).toEqual(['dly/SCE/202612240000'])

    isOut = true
    vi.setSystemTime(Date.parse('2026-12-24T07:40:00Z'))
    const depths = await snowDepths.current()
    expect(depths?.today.get('S0')?.value).toBe(30)
    expect(depths?.before?.get('S0')?.value).toBe(22)
    expect(asked.slice(4)).toEqual(['dly/SCE/202612240000'])
  })

  it('looks again after ten minutes when ČHMÚ sent nothing at all', async () => {
    answer = () => new Response('Bad Gateway', { status: 502 })
    const { snowDepths } = await import('./snowDepth')
    expect(await snowDepths.current()).toBeNull()

    answer = (url) => features(30, timeIn(url))
    vi.setSystemTime(START + 9 * 60_000)
    expect(await snowDepths.current()).toBeNull()
    vi.setSystemTime(START + 11 * 60_000)
    expect((await snowDepths.current())?.today.get('S0')?.value).toBe(30)
  })
})
