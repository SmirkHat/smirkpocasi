import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchForecaProbabilities, forecaProbabilities } from '../../../handlers/foreca'
import { probabilityReport, saveProbabilityPairs, scoreProbabilityPairs } from './probability'
import { benchmarkReport } from './report'
import { hourlyValues } from './series'
import { openBenchmarkDb, saveObservations } from './store'

const HOUR = 3600
const start = Date.parse('2026-07-15T00:00Z') / 1000
const at = (hours: number) => start + hours * HOUR
const all = { station: null, month: null }

describe('Foreca hourly probabilities', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('only uses a server key with explicit opt-in and sends it in a header', async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ forecast: [{ time: '2026-07-15T03:00+02:00', precipProb: 0 }] }))
    vi.stubGlobal('fetch', request)
    vi.stubEnv('FORECA_BENCHMARK_ENABLED', '0')
    vi.stubEnv('FORECA_API_KEY', 'example')
    const place = { lat: 50, lon: 14 }
    expect(await fetchForecaProbabilities(place)).toBeNull()
    vi.stubEnv('FORECA_BENCHMARK_ENABLED', '1')
    vi.stubEnv('FORECA_API_KEY', '')
    expect(await fetchForecaProbabilities(place)).toBeNull()
    expect(request).not.toHaveBeenCalled()
    vi.stubEnv('FORECA_API_KEY', 'example')
    expect(await fetchForecaProbabilities(place)).toEqual(new Map([[at(1), 0]]))
    expect(request).toHaveBeenCalledWith(
      'https://weatherapi.foreca.net/api/v1/forecast/hourly/14,50?periods=169&tz=UTC',
      expect.objectContaining({ headers: { Authorization: 'Bearer example' } }),
    )
  })

  it('keeps distinct hours through the repeated local hour and rejects ambiguous or invalid data', () => {
    const forecast = [
      { time: '2026-10-25T02:00+02:00', precipProb: 100 },
      { time: '2026-10-25T02:00+01:00', precipProb: 0 },
      { time: '2026-10-25T03:00', precipProb: 55 },
      { time: '2026-10-25T03:10Z', precipProb: 55 },
      ...[null, undefined, -1, 101, NaN, '0'].map((precipProb) => ({ time: '2026-10-25T05:00Z', precipProb })),
    ]
    expect([...forecaProbabilities({ forecast })]).toEqual([
      [Date.parse('2026-10-25T00:00Z') / 1000, 100],
      [Date.parse('2026-10-25T01:00Z') / 1000, 0],
    ])
  })
})

describe('paired Brier score', () => {
  it('matches hour starts to ends, skips partial and missing hours, and counts each pair once', () => {
    const db = openBenchmarkDb(':memory:')
    const probabilities = new Map<number, number>()
    hourlyValues({
      series: [],
      isConsensus: true,
      probabilities,
      utcOffsetSeconds: 0,
      hourly: {
        time: [0, 1, 2, 3, 4].map((h) => `2026-07-15T0${h}:00`),
        precipitation_probability: [0, 60, 10, 50, null],
      },
    })
    expect(probabilities).toEqual(new Map([[at(1), 0], [at(2), 60], [at(3), 10], [at(4), 50]]))
    const foreca = new Map([[at(1), 0], [at(2), 80], [at(3), 30], [at(4), 90], [at(5), 50]])
    saveProbabilityPairs(db, '11518', start + 1, foreca, probabilities)
    saveProbabilityPairs(db, '11518', start + 1, foreca, probabilities)
    expect(db.prepare('SELECT count(*) AS n FROM probability_pair').get()?.n).toBe(3)
    saveObservations(db, '11518', new Map([
      [at(2), { rain: 0.2, temperature: 10, wind: null }],
      [at(3), { rain: null, temperature: 9, wind: null }],
      [at(4), { rain: 0, temperature: 2, wind: null }],
    ]))
    scoreProbabilityPairs(db, at(4))
    expect(probabilityReport(db, all)[0]?.n).toBe(1)
    saveObservations(db, '11518', new Map([[at(3), { rain: 0.1, temperature: null, wind: null }]]))
    scoreProbabilityPairs(db, at(5))
    scoreProbabilityPairs(db, at(6))
    const filter = { ...all, dataset: 'live', field: 'rain' } as const
    const report = benchmarkReport(db, filter)
    expect(report.probability[0]).toMatchObject({ id: 'short', n: 2, wet: 1 })
    expect(report.probability[0].foreca).toBeCloseTo((0.04 + 0.09) / 2)
    expect(report.probability[0].consensus).toBeCloseTo((0.16 + 0.01) / 2)
    expect(report.months).toEqual(['2026-07'])
    expect(report.sources).toEqual([])
    expect(benchmarkReport(db, { ...filter, dataset: 'archive' }).probability).toEqual([])
    expect(probabilityReport(db, { ...all, station: '11723' })).toEqual([])
    expect(probabilityReport(db, { ...all, month: '2026-06' })).toEqual([])
    expect(db.prepare('SELECT * FROM probability_pair').all()).toEqual([])
    db.close()
  })

  it('keeps leads separate and expires unmatched forecasts', () => {
    const db = openBenchmarkDb(':memory:')
    const values = new Map([1, 24, 25, 73, 169].map((hour) => [at(hour), 100]))
    saveProbabilityPairs(db, '11518', start, values, values)
    saveObservations(db, '11518', new Map([24, 25, 73].map((hour) => [at(hour), { temperature: 8, wind: null, rain: 0 }])))
    scoreProbabilityPairs(db, at(74))
    expect(probabilityReport(db, all).map(({ id, n }) => [id, n])).toEqual([['short', 1], ['medium', 1], ['long', 1]])
    expect(db.prepare('SELECT * FROM probability_pair').all()).toEqual([])
    db.close()
  })
})
