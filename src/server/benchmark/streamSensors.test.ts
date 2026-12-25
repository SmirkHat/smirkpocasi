import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openBenchmarkDb, saveObservations } from './store'
import { collectStreamSensors, saveStreamReadings, streamReadings } from './streamSensors'

const seconds = (time: string) => Date.parse(time) / 1000
const FILE = {
  hlasice: [
    { ORP: 'BI-01', uroven: 'NORMAL', Hladina: 12, Teplota: -4.7, Vlhkost: 98, Posledni_mereni: '2026-12-25 04:39:11' },
    { ORP: 'KA-02', uroven: 'NORMAL', Hladina: 5, Teplota: 0, Vlhkost: 96.6, Posledni_mereni: '2026-07-01 04:41:52' },
    { ORP: 'KA-01', uroven: 'NORMAL', Hladina: 20, Teplota: 0, Vlhkost: 0, Posledni_mereni: '2026-12-25 04:31:30' },
    { ORP: 'KA-12', uroven: 'VYPNUTO' },
  ],
}

describe('stream sensors', () => {
  it('reads Czech local time and knows a missing thermometer from freezing point', () => {
    expect(streamReadings(FILE)).toEqual([
      { sensor: 'BI-01', measured: seconds('2026-12-25T03:39:11Z'), temperature: -4.7, humidity: 98 },
      { sensor: 'KA-02', measured: seconds('2026-07-01T02:41:52Z'), temperature: 0, humidity: 96.6 },
    ])
    expect(streamReadings({ error: 'maintenance' })).toEqual([])
  })

  it('keeps a repeated reading once, drops what is over a year old and leaves the benchmark alone', () => {
    const db = openBenchmarkDb(':memory:')
    saveObservations(db, '11518', new Map([[seconds('2026-12-25T03:00:00Z'), { temperature: 1, wind: 2, rain: 0 }]]))
    const now = seconds('2026-12-25T04:00:00Z')
    const old = { sensor: 'BI-01', measured: seconds('2025-11-01T00:00:00Z'), temperature: 9, humidity: 90 }
    const kept = { ...old, measured: seconds('2025-12-01T00:00:00Z') }
    saveStreamReadings(db, [old, kept, ...streamReadings(FILE)], now)
    saveStreamReadings(db, streamReadings(FILE), now + 3600)

    const stored = db.prepare('SELECT sensor, measured, temperature FROM stream_reading ORDER BY measured').all()
    expect(stored.map(({ measured }) => measured)).toEqual([kept.measured, seconds('2026-07-01T02:41:52Z'), seconds('2026-12-25T03:39:11Z')])
    expect(db.prepare('SELECT COUNT(*) AS n FROM observation').get()).toEqual({ n: 1 })
  })

  describe('collecting', () => {
    beforeEach(() => vi.useFakeTimers({ now: Date.parse('2026-12-25T04:00:00Z') }))
    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    it('asks once an hour and survives a broken source', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const db = openBenchmarkDb(':memory:')
      const answers = [new Response('Bad Gateway', { status: 502 }), new Response('<html>'), Response.json(FILE)]
      const upstream = vi.fn(async () => answers.shift() ?? Response.json(FILE))
      vi.stubGlobal('fetch', upstream)

      collectStreamSensors(db)
      await vi.advanceTimersByTimeAsync(59 * 60_000)
      expect(upstream).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2 * 60 * 60_000)
      expect(upstream).toHaveBeenCalledTimes(3)
      expect(log).toHaveBeenCalledTimes(2)
      expect(db.prepare('SELECT COUNT(*) AS n FROM stream_reading').get()).toEqual({ n: 2 })
    })
  })
})
