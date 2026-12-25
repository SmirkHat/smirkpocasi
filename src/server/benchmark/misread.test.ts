import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MISREAD_DATASET } from './config'
import { benchmarkReport } from './report'
import { emptyCounts } from './scoring'
import type { ScoreCell } from './scoring'
import type { BenchmarkDb } from './store'
import { openBenchmarkDb, saveForecastRows, saveObservations, saveScores, saveSnapshot, setLastSlot, setMeta } from './store'
import { scoreForecasts } from './verify'

const HOUR = 3600
const ISSUED = Date.UTC(2026, 11, 26, 7, 20) / 1000
const VALID = Date.UTC(2026, 11, 26, 20) / 1000
const SLOT = Date.UTC(2026, 11, 26, 7, 20)
const PRAHA = '11518'

let dir: string
let db: BenchmarkDb

const open = () => openBenchmarkDb(join(dir, 'benchmark.sqlite'))
const reopen = () => {
  db.close()
  db = open()
}
const scores = () => db.prepare('SELECT * FROM score ORDER BY dataset, month, station, source, field, bucket').all() as any[]
const inDataset = (dataset: string) => scores().filter((row) => row.dataset === dataset)
const named = (rows: any[]) => rows.map((row) => `${row.source} ${row.field}`)

function cell(source: string, field: ScoreCell['field'], n = 100, sumAbs = 1 / 3): ScoreCell {
  return { dataset: 'live', month: '2026-12', station: PRAHA, source, field, bucket: 24, ...emptyCounts(), n, sumAbs }
}

/** What the version before the fix leaves behind: no trace of the new markers. */
function collectWithOldCode(slotMs: number, cells: ScoreCell[]) {
  saveScores(db, new Map(cells.map((entry) => [`${entry.source}|${entry.field}`, entry])))
  setMeta(db, 'last_slot', String(slotMs))
}

function storeForecast(source: string, issued: number) {
  saveSnapshot(db, { station: PRAHA, source, issued, delivered: true, reachHours: 48 })
  saveForecastRows(db, PRAHA, source, issued, [{ valid: VALID, temperature: 11, wind: 20, rain: 3 }])
}

function measure() {
  const hours = Array.from({ length: 8 }, (_, back) => VALID + (1 - back) * HOUR)
  saveObservations(db, PRAHA, new Map(hours.map((hour) => [hour, { temperature: 10, wind: 18, rain: 0.5 }])))
}

const OLD_RESULTS = [
  cell('aladin', 'temperature'),
  cell('aladin', 'wind'),
  cell('aladin', 'rain'),
  cell('meteosource', 'temperature'),
  cell('meteosource', 'rain'),
  cell('icon_d2', 'rain', 100, 0.1 + 0.2),
  cell('consensus_open', 'temperature', 100, 1e-17),
]

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'benchmark-'))
  db = open()
  db.prepare('DELETE FROM meta').run()
})

afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true })
})

describe('results of misread sources', () => {
  it('leave the live totals, stay in the file and change nothing else', () => {
    collectWithOldCode(SLOT, OLD_RESULTS)
    const before = scores()
    reopen()

    expect(named(inDataset(MISREAD_DATASET))).toEqual(['aladin rain', 'meteosource rain', 'meteosource temperature'])
    expect(scores().map(({ dataset, ...row }) => row).sort(bySource)).toEqual(before.map(({ dataset, ...row }) => row).sort(bySource))
    expect(named(inDataset('live'))).toEqual(['aladin temperature', 'aladin wind', 'consensus_open temperature', 'icon_d2 rain'])
  })

  it('move once, however often the store is opened', () => {
    collectWithOldCode(SLOT, OLD_RESULTS)
    reopen()
    saveScores(db, new Map([['new', cell('aladin', 'rain', 7)]]))
    const once = scores()
    reopen()
    reopen()
    expect(scores()).toEqual(once)
    expect(inDataset('live').find((row) => row.source === 'aladin' && row.field === 'rain')?.n).toBe(7)
  })

  it('are complete or untouched after a crash in the middle', () => {
    collectWithOldCode(SLOT, OLD_RESULTS)
    const before = scores()
    db.exec("CREATE TRIGGER crash BEFORE INSERT ON meta WHEN NEW.key = 'right_reading_slot' BEGIN SELECT RAISE(ABORT, 'crash'); END")
    expect(reopen).toThrow('crash')
    const sqlite = process.getBuiltinModule('node:sqlite')
    db = new sqlite.DatabaseSync(join(dir, 'benchmark.sqlite'))
    expect(scores()).toEqual(before)

    db.exec('DROP TRIGGER crash')
    reopen()
    expect(inDataset(MISREAD_DATASET)).toHaveLength(3)
  })

  it('do not exist in an empty file, and new results count from the first slot', () => {
    reopen()
    storeForecast('aladin', ISSUED)
    measure()
    scoreForecasts(db, VALID + 2 * HOUR)
    setLastSlot(db, SLOT)
    reopen()
    expect(named(inDataset('live'))).toEqual(['aladin rain', 'aladin temperature', 'aladin wind'])
    expect(inDataset(MISREAD_DATASET)).toEqual([])
  })

  it('keep out of the live totals when the old forecast is verified later', () => {
    collectWithOldCode(SLOT, OLD_RESULTS)
    for (const source of ['aladin', 'meteosource', 'icon_d2']) storeForecast(source, ISSUED)
    reopen()
    for (const source of ['aladin', 'meteosource', 'icon_d2']) storeForecast(source, ISSUED + 6 * HOUR)
    measure()
    scoreForecasts(db, VALID + 2 * HOUR)

    const total = (dataset: string, source: string, field: string) =>
      inDataset(dataset).filter((row) => row.source === source && row.field === field).reduce((sum, row) => sum + row.n, 0)
    // One old and one new forecast each, on top of the 100 pairs from before.
    expect([total('live', 'aladin', 'rain'), total(MISREAD_DATASET, 'aladin', 'rain')]).toEqual([1, 101])
    expect([total('live', 'aladin', 'temperature'), total(MISREAD_DATASET, 'aladin', 'temperature')]).toEqual([102, 0])
    expect([total('live', 'meteosource', 'wind'), total(MISREAD_DATASET, 'meteosource', 'wind')]).toEqual([1, 1])
    expect([total('live', 'icon_d2', 'rain'), total(MISREAD_DATASET, 'icon_d2', 'rain')]).toEqual([102, 0])
  })

  it('move again after the previous version has collected in between', () => {
    collectWithOldCode(SLOT, OLD_RESULTS)
    reopen()
    collectWithOldCode(SLOT + 6 * HOUR * 1000, [cell('aladin', 'rain', 5), cell('icon_d2', 'rain', 5)])
    reopen()
    expect(inDataset('live').some((row) => row.source === 'aladin' && row.field === 'rain')).toBe(false)
    expect(inDataset(MISREAD_DATASET).find((row) => row.source === 'aladin')?.n).toBe(105)
    expect(inDataset('live').find((row) => row.source === 'icon_d2')?.n).toBe(105)
  })

  it('mark the first snapshot of the new consensus, and only next to older ones', () => {
    const changedAt = () => (benchmarkReport(db, { dataset: 'live', field: 'rain', station: null, month: null }) as any).status.consensusChangedAt
    reopen()
    storeForecast('icon_d2', ISSUED - 6 * HOUR)
    // A file that this version began has one consensus only.
    expect(changedAt()).toBeNull()

    db.prepare('DELETE FROM meta').run()
    collectWithOldCode(SLOT, OLD_RESULTS)
    storeForecast('icon_d2', ISSUED)
    reopen()
    expect(changedAt()).toBeNull()
    storeForecast('icon_d2', ISSUED + 6 * HOUR)
    storeForecast('icon_d2', ISSUED + 12 * HOUR)
    reopen()
    expect(changedAt()).toBe(ISSUED + 6 * HOUR)
  })

  it('appear in no report, and their days earn the new results no rank', () => {
    const day = 24 * HOUR
    for (let back = 20; back > 0; back -= 1) storeForecast('aladin', ISSUED - back * day)
    collectWithOldCode(SLOT, OLD_RESULTS)
    reopen()
    const report = (field: 'rain' | 'temperature') =>
      benchmarkReport(db, { dataset: 'live', field, station: null, month: null }) as any
    expect(report('rain').sources.map((source: any) => source.id)).toEqual(['icon_d2'])
    expect(report('rain').status.livePairs).toBe(400)

    storeForecast('aladin', ISSUED + 6 * HOUR)
    measure()
    scoreForecasts(db, VALID + 2 * HOUR)
    const daysOf = (field: 'rain' | 'temperature') => report(field).sources.find((source: any) => source.id === 'aladin').days
    expect([daysOf('rain'), daysOf('temperature')]).toEqual([1, 21])
  })
})

function bySource(a: any, b: any) {
  return `${a.source} ${a.field}`.localeCompare(`${b.source} ${b.field}`)
}
