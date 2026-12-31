import { afterEach, expect, it, vi } from 'vitest'
import { hasFlowOutlook, readOutlook, riverOutlook } from './riverOutlook'

const station = { objID: '0-203-1-200100', river: 'Vltava', lat: 50.027483, lon: 14.396874 }
const now = Date.parse('2026-12-31T13:00Z')
const reach = 230397631
const raw = {
  metadata: { river_id: reach, units: { short: 'cms' }, start_date: '2026-12-31T00:00Z' },
  datetime: ['2026-12-31T12:00Z', '2027-01-01T11:00Z', '2027-01-01T12:00Z', '2027-01-02T12:00Z', '2027-01-03T12:00Z', '2027-01-04T12:00Z'],
  flow_25p: [1, 1, 0, '', 5, 1],
  flow_med: [2, 2, 1, '', 2, 2],
  flow_75p: [3, 3, 3, '', 3, 3],
}
const result = [{ time: Date.parse('2027-01-01T12:00Z'), low: 0, median: 1, high: 3 }]

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('only enables an exact mapping while the station remains on the same river at the same location', () => {
  expect(hasFlowOutlook(station)).toBe(true)
  expect(hasFlowOutlook({ ...station, river: 'Berounka' })).toBe(false)
  expect(hasFlowOutlook({ ...station, lon: 14.4 })).toBe(false)
  expect(hasFlowOutlook({ ...station, objID: 'toString' })).toBe(false)
})

it('selects only the next three noons UTC and drops gaps, invalid quantiles and stale runs', () => {
  expect(readOutlook(raw, reach, now)).toEqual(result)
  expect(readOutlook(raw, reach + 1, now)).toEqual([])
  expect(readOutlook(raw, reach, now + 48 * 3600_000)).toEqual([])
  expect(readOutlook({ ...raw, metadata: { ...raw.metadata, units: { short: 'cfs' } } }, reach, now)).toEqual([])
})

it('shares a validated forecast and never requests arbitrary reaches', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const upstream = vi.fn(async () => Response.json(raw))
  vi.stubGlobal('fetch', upstream)
  const get = (id: string) => riverOutlook(new Request('https://test.local/api/river-outlook?station=' + id))
  expect((await get(String(reach))).status).toBe(404)
  expect(upstream).not.toHaveBeenCalled()
  const answers = await Promise.all([get(station.objID), get(station.objID)])
  for (const answer of answers) expect(await answer.json()).toEqual(result)
  expect(upstream).toHaveBeenCalledOnce()
  expect(upstream).toHaveBeenCalledWith(expect.stringContaining('/forecaststats/230397631?'), expect.anything())
  upstream.mockRejectedValue(new Error('timeout'))
  vi.setSystemTime(now + 4 * 3_600_000)
  expect(await (await get(station.objID)).json()).toEqual(result)
  expect(upstream).toHaveBeenCalledTimes(2)
  vi.setSystemTime(now + 25 * 3_600_000)
  expect((await get(station.objID)).status).toBe(502)
})
