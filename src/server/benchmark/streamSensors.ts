import { numberOrNull, parsePragueTime } from '../../utils/weatherMath'
import { inTransaction, type BenchmarkDb } from './store'

/**
 * Thermometers of the flood sensors at small streams in the Ústí region. They stand 52 m below their surroundings, where
 * no ČHMÚ station is, but nobody keeps their history, so it is collected here until there are enough clear nights to
 * judge them. Nothing on the page reads it: a sensor over water or in the shade needs its usual departure removed first.
 */
const SENSORS_URL = 'https://voda.portabo.org/api/aktualne.json'
/** Each sensor measures once an hour, at its own minute. */
const COLLECT_EVERY_MS = 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 15 * 1000
/** A year with every season, and a month to compare it with the next one. */
const KEEP_DAYS = 400
const SECONDS_PER_DAY = 24 * 60 * 60

/** Time comes first in the key, so that dropping the oldest rows never walks through the whole table. */
const TABLE = `
  CREATE TABLE IF NOT EXISTS stream_reading (
    measured INTEGER NOT NULL,
    sensor TEXT NOT NULL,
    temperature REAL NOT NULL,
    humidity REAL NOT NULL,
    PRIMARY KEY (measured, sensor)
  ) WITHOUT ROWID;
`

export type StreamReading = { sensor: string; measured: number; temperature: number; humidity: number }

/** `measured` is in epoch seconds. The file has Czech local time without saying so. */
export function streamReadings(file: any): StreamReading[] {
  return (file?.hlasice ?? []).flatMap(({ ORP: sensor, Teplota, Vlhkost, Posledni_mereni }) => {
    const temperature = numberOrNull(Teplota)
    const humidity = numberOrNull(Vlhkost)
    const measured = parsePragueTime(Posledni_mereni).getTime() / 1000
    if (!sensor || temperature === null || !Number.isFinite(measured)) return []
    // A sensor without a thermometer sends zero for both. Real air is never that dry.
    if (!humidity) return []
    return [{ sensor, measured, temperature, humidity }]
  })
}

/** The file repeats the last reading of a silent sensor for days; the key drops it. */
export function saveStreamReadings(db: BenchmarkDb, readings: StreamReading[], now: number) {
  db.exec(TABLE)
  inTransaction(db, () => {
    const insert = db.prepare('INSERT OR IGNORE INTO stream_reading (sensor, measured, temperature, humidity) VALUES (?, ?, ?, ?)')
    for (const { sensor, measured, temperature, humidity } of readings) insert.run(sensor, measured, temperature, humidity)
    db.prepare('DELETE FROM stream_reading WHERE measured < ?').run(now - KEEP_DAYS * SECONDS_PER_DAY)
  })
}

async function collect(db: BenchmarkDb) {
  try {
    const response = await fetch(SENSORS_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    saveStreamReadings(db, streamReadings(await response.json()), Math.floor(Date.now() / 1000))
  } catch (error) {
    // An unhandled rejection would bring the whole API down, over a collection nobody waits for.
    console.error('[benchmark] stream sensors', error instanceof Error ? error.message : String(error))
  }
}

export function collectStreamSensors(db: BenchmarkDb) {
  void collect(db)
  setInterval(() => void collect(db), COLLECT_EVERY_MS)
}
