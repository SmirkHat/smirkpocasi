import { beforeEach, describe, expect, it } from 'vitest'
import { isFromYesterday, yesterdaySentence } from '../../utils/yesterdayCheck'
import { SOURCE_CONSENSUS_OPEN, STATIONS } from './config'
import { openBenchmarkDb, saveForecastRows, saveObservations } from './store'
import type { BenchmarkDb } from './store'
import { yesterdayCheck } from './yesterday'

const RUZYNE = '11518'
const PRAHA = { lat: 50.0755, lon: 14.4378, elevation: 251 }
const HOUR = 3600
/** 24 December, midnight in Prague. */
const MIDNIGHT = Date.parse('2026-12-23T23:00:00Z') / 1000
const NOW = Date.parse('2026-12-25T07:20:00Z')
const at = (hour: number) => MIDNIGHT + hour * HOUR
/** The 19:20 UTC snapshot of the evening before. */
const EVENING_BEFORE = at(-3) + 1200

let db: BenchmarkDb

function saveForecast(issued: number, { temperature = 6, rain = 0, station = RUZYNE }: { temperature?: number; rain?: number | null; station?: string } = {}) {
  const rows = Array.from({ length: 24 }, (_, hour) => ({ valid: at(hour), temperature: hour === 14 ? temperature : 3, wind: 5, rain }))
  saveForecastRows(db, station, SOURCE_CONSENSUS_OPEN, issued, rows)
}

function saveMeasured({ temperature = 7, wetHours = [] as number[], coldest = 5, station = RUZYNE } = {}) {
  saveObservations(
    db,
    station,
    new Map(Array.from({ length: 24 }, (_, hour) => [at(hour), { temperature: hour === 14 ? temperature : coldest, wind: 4, rain: wetHours.includes(hour) ? 1.7 : 0 }])),
  )
}

const sentence = (place = PRAHA, now = NOW) => {
  const check = yesterdayCheck(db, place, now)
  return check && `${check.station}: ${yesterdaySentence(check)}`
}

beforeEach(() => {
  db = openBenchmarkDb(':memory:')
})

describe('yesterday against its forecast', () => {
  it('puts the forecast of the evening before next to the nearest station', () => {
    saveForecast(EVENING_BEFORE)
    saveMeasured()
    expect(sentence()).toBe('Praha Ruzyně: Včera ve 14:00 mělo být 6° a bylo 7°. Pršet nemělo a nepršelo.')
  })

  it('admits a miss and counts rain of 8:00 to 20:00 only', () => {
    saveForecast(EVENING_BEFORE, { temperature: -1.4, rain: 0.1 })
    saveMeasured({ temperature: 3.2, wetHours: [11, 16] })
    expect(sentence()).toBe('Praha Ruzyně: Včera ve 14:00 mělo být −1° a bylo 3°. Pršet nemělo, ale pršelo.')

    db = openBenchmarkDb(':memory:')
    saveForecast(EVENING_BEFORE, { temperature: 7, rain: 1.2 })
    saveMeasured({ wetHours: [2, 8, 22] })
    expect(sentence()).toBe('Praha Ruzyně: Včera ve 14:00 mělo být 7° a také bylo. Pršet mělo, ale nepršelo.')
  })

  it('uses the last forecast before midnight, not a later one that already knew more', () => {
    saveForecast(EVENING_BEFORE - 6 * HOUR, { temperature: 1 })
    saveForecast(EVENING_BEFORE, { temperature: 6 })
    saveForecast(EVENING_BEFORE + 6 * HOUR, { temperature: 7 })
    saveMeasured()
    expect(yesterdayCheck(db, PRAHA, NOW)?.temperature).toEqual({ forecast: 6, measured: 7 })
  })

  it('knows which day it describes, so an answer from before midnight can be dropped', () => {
    saveForecast(EVENING_BEFORE)
    saveMeasured()
    const check = yesterdayCheck(db, PRAHA, NOW)!
    expect(check.date).toBe('2026-12-24')
    expect(isFromYesterday(check, NOW)).toBe(true)
    expect(isFromYesterday(check, Date.parse('2026-12-25T23:05:00Z'))).toBe(false)
  })

  it('leaves rain out when the gauge may have frozen or no forecast of it was stored', () => {
    saveForecast(EVENING_BEFORE)
    saveMeasured({ coldest: 1 })
    expect(sentence()).toBe('Praha Ruzyně: Včera ve 14:00 mělo být 6° a bylo 7°.')

    db = openBenchmarkDb(':memory:')
    saveForecast(EVENING_BEFORE, { rain: null })
    saveMeasured()
    expect(sentence()).toBe('Praha Ruzyně: Včera ve 14:00 mělo být 6° a bylo 7°.')
  })

  it('takes a station at a similar altitude, not the closest one on a mountain top', () => {
    for (const { id } of STATIONS) {
      saveForecast(EVENING_BEFORE, { station: id })
      saveMeasured({ station: id })
    }
    const stationFor = (lat: number, lon: number, elevation: number | null) => yesterdayCheck(db, { lat, lon, elevation }, NOW)?.station ?? null

    expect(stationFor(49.685, 18.35, 300)).toBe('Ostrava Mošnov') // Frýdek-Místek, 17 km from Lysá hora
    expect(stationFor(49.26, 13.9, 393)).toBeNull() // Strakonice, below Churáňov
    expect(stationFor(50.561, 15.913, 414)).toBeNull() // Trutnov, below Pec pod Sněžkou
    expect(stationFor(50.69, 15.73, 830)).toBe('Pec pod Sněžkou')
    expect(stationFor(49.55, 18.45, 1300)).toBe('Lysá hora')
    expect(stationFor(50.0755, 14.4378, null)).toBeNull()
  })

  it('is silent without a snapshot from that evening, without the measurement and far from every station', () => {
    saveForecast(EVENING_BEFORE - 24 * HOUR)
    saveMeasured()
    expect(sentence()).toBeNull()
    saveForecast(EVENING_BEFORE)
    expect(sentence({ lat: 52.52, lon: 13.4, elevation: 38 })).toBeNull()
    expect(sentence(PRAHA, NOW + 24 * HOUR * 1000)).toBeNull()

    db = openBenchmarkDb(':memory:')
    saveForecast(EVENING_BEFORE)
    expect(sentence()).toBeNull()
  })
})
