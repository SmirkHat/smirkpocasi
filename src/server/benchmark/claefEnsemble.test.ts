import { afterEach, expect, it, vi } from 'vitest'
import { fetchClaefPercentile, parseEnsemble } from './claefEnsemble'
import { STATIONS } from './config'

const TIMES = ['2026-12-25T06:00+00:00', '2026-12-25T07:00+00:00']

/** GeoSphere's answer: every station on its closest grid point, warmer by a degree from one station to the next. */
function answer(places = STATIONS) {
  const spread = { '2t_p10': -1, '2t_p50': 0, '2t_p90': 1 }
  return {
    timestamps: TIMES,
    features: places.map(({ lat, lon }, index) => ({
      geometry: { coordinates: [lon + 0.004, lat - 0.003] as [number, number] },
      properties: { parameters: Object.fromEntries(Object.entries(spread).map(([name, away]) => [name, { data: [index + away, null] }])) },
    })),
  }
}

afterEach(() => vi.unstubAllGlobals())

it('gives every station its own three percentiles', () => {
  const places = parseEnsemble(answer())
  expect(places.size).toBe(STATIONS.length)
  expect(places.get(STATIONS[3].id)).toEqual({
    p10: [{ time: '2026-12-25T06:00:00.000Z', temperature: 2 }, { time: '2026-12-25T07:00:00.000Z', temperature: null }],
    p50: [{ time: '2026-12-25T06:00:00.000Z', temperature: 3 }, { time: '2026-12-25T07:00:00.000Z', temperature: null }],
    p90: [{ time: '2026-12-25T06:00:00.000Z', temperature: 4 }, { time: '2026-12-25T07:00:00.000Z', temperature: null }],
  })
})

it('refuses an answer with missing or swapped places', () => {
  expect(() => parseEnsemble(answer(STATIONS.slice(1)))).toThrow()
  expect(() => parseEnsemble(answer([...STATIONS].reverse()))).toThrow()
})

it('asks once for all stations of a snapshot', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    return Response.json(answer())
  })
  for (const { id } of STATIONS) await fetchClaefPercentile(id, 'p50')
  await fetchClaefPercentile(STATIONS[0].id, 'p90')
  expect(asked).toHaveLength(1)
  expect(new URL(asked[0]).searchParams.getAll('lat_lon')).toHaveLength(STATIONS.length)
})
