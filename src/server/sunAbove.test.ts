import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SafeUntil } from './mountains'
import { sunAbove, type Sunshine } from './sunAbove'

const at = (time: string) => Date.parse(`2026-12-24T${time}:00Z`)
const MINUTE = 60_000
const STATIONS = [
  { id: 'C1CHUR01', lat: 49.068, lon: 13.615, elevation: 1117.8 },
  { id: 'C1KHUT01', lat: 48.986, lon: 13.772, elevation: 997 },
  { id: 'C4ROKY01', lat: 49.015, lon: 13.418, elevation: 1098 },
  { id: 'H1LUCB01', lat: 50.735, lon: 15.698, elevation: 1413 },
  { id: 'H1PECS01', lat: 50.692, lon: 15.729, elevation: 816 },
  { id: 'C1STRK01', lat: 49.261, lon: 13.902, elevation: 393 },
]
const STRAKONICE = { lat: 49.261, lon: 13.902, elevation: 393 }
const file = (values: Record<string, number>, time = '2026-12-24T06:00:00Z') => new Map(Object.entries(values).map(([id, value]) => [id, { value, time }]))

describe('sun above the clouds', () => {
  const newest = at('10:40')
  const now = at('11:00')
  const hour = (seconds: number, until = newest) => new Map(Array.from({ length: 6 }, (_, step) => [until - step * 10 * MINUTE, seconds]))
  const measured = (valley: Map<number, number>, mountain: Map<number, number>): Sunshine => ({ newest, stations: new Map([['C1STRK01', valley], ['C1CHUR01', mountain]]) })
  const sky = { temperature: 1, weatherCode: 3, sunrise: 8 * 60, sunset: 16 * 60 + 5 }
  const ask = (sun: Sunshine, { mountain = 3, ...changes }: Partial<typeof sky> & { mountain?: number } = {}, time = now, safeUntil: SafeUntil = () => Infinity) =>
    sunAbove(STRAKONICE, { ...sky, ...changes }, STATIONS, sun, file({ C1CHUR01: mountain }), time, safeUntil)

  it('names the mountain with an hour of sun while the lowland had none', () => {
    expect(ask(measured(hour(0), hour(600)))).toEqual({
      name: 'Churáňov', where: 'na Churáňově', temperature: 3, elevation: 1118, distanceKm: 30, measuredAt: '2026-12-24T10:40:00.000Z', safeUntil: null,
    })
  })

  it('accepts a station that is always a reading behind, with its own time', () => {
    expect(ask(measured(hour(0), hour(600, at('10:20'))))?.measuredAt).toBe('2026-12-24T10:20:00.000Z')
    expect(ask(measured(hour(0), hour(600, at('10:10'))))).toBeNull()
  })

  it('stays silent when it is not cloudy below', () => {
    expect(ask(measured(hour(10), hour(600)))).toBeNull()
    expect(ask(measured(hour(0), hour(600)), { weatherCode: 1 })).toBeNull()
  })

  it('stays silent about gaps in the clouds', () => {
    expect(ask(measured(hour(0), hour(500)))).toBeNull()
    const clouding = hour(600).set(newest, 100)
    expect(ask(measured(hour(0), clouding))).toBeNull()
    // 725 m higher and 4 °C colder is ordinary air, not an inversion.
    expect(ask(measured(hour(0), hour(600)), { mountain: -3 })).toBeNull()
  })

  it('does not guess when a reading is missing', () => {
    const gap = hour(600)
    gap.delete(at('10:10'))
    expect(ask(measured(hour(0), gap))).toBeNull()
    expect(ask({ newest, stations: new Map([['C1CHUR01', hour(600)]]) })).toBeNull()
  })

  it('keeps quiet when it is too early or too late for a trip', () => {
    const sun = measured(hour(0), hour(600))
    expect(ask(sun, {}, at('08:20'))).toBeNull()
    expect(ask(sun, {}, at('13:10'))).toBeNull()
  })

  it('only advertises mountains that are known to be safe, and as long as they are', () => {
    expect(ask(measured(hour(0), hour(600)), {}, now, () => null)).toBeNull()
    expect(ask(measured(hour(0), hour(600)), {}, now, () => at('11:30'))?.safeUntil).toBe('2026-12-24T11:30:00.000Z')
  })
})

describe('the sunshine files', () => {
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

  it('loads an hour of sunshine once, then one file every ten minutes', async () => {
    answer = (url) => features(600, timeIn(url))
    const { sunshine } = await import('./sunAbove')
    const first = await sunshine.current()
    expect(asked).toHaveLength(8)
    expect(first.newest).toBe(at('10:40'))

    vi.setSystemTime(START + 10 * MINUTE)
    const second = await sunshine.current()
    expect(asked.slice(8)).toEqual(['10m/SSV10M/202612241050'])
    expect([...second.stations.get('S0')!.keys()].sort()).toHaveLength(8)
  })
})
