import { WET_HOUR_MM } from '../../utils/hourlyForecast'
import { COLD_GAUGE_CELSIUS, HORIZON_GROUPS, leadBucket } from './config'
import { monthOf } from './scoring'
import { inTransaction, type BenchmarkDb } from './store'

const HOUR = 3600

/** Both maps use the end of the measured hour. Exclude hours already underway at collection. */
export function saveProbabilityPairs(
  db: BenchmarkDb, station: string, issued: number, foreca: Map<number, number>, consensus: Map<number, number>,
) {
  const insert = db.prepare('INSERT OR IGNORE INTO probability_pair VALUES (?, ?, ?, ?, ?)')
  for (const [valid, percent] of foreca) {
    const prediction = consensus.get(valid)
    if (prediction === undefined || valid - issued < HOUR || valid - issued > 168 * HOUR) continue
    insert.run(station, issued, valid, percent / 100, prediction / 100)
  }
}

export function scoreProbabilityPairs(db: BenchmarkDb, now: number) {
  inTransaction(db, () => {
    // ČHMÚ can fill gaps for three days. Keep only the sums after scoring.
    db.prepare('DELETE FROM probability_pair WHERE valid < ?').run(now - 72 * HOUR)
    const pairs = db.prepare(`
      SELECT station, issued, valid, foreca, consensus, rain, temperature
      FROM probability_pair JOIN observation USING (station, valid)
      WHERE valid <= ? AND rain IS NOT NULL AND temperature IS NOT NULL
    `).all(now) as unknown as {
      station: string; issued: number; valid: number; foreca: number; consensus: number; rain: number; temperature: number
    }[]
    const remove = db.prepare('DELETE FROM probability_pair WHERE station = ? AND issued = ? AND valid = ?')
    const add = db.prepare(`
      INSERT INTO probability_score VALUES (?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT (station, month, bucket) DO UPDATE SET
        n = n + 1, wet = wet + excluded.wet,
        foreca_sq = foreca_sq + excluded.foreca_sq, consensus_sq = consensus_sq + excluded.consensus_sq
    `)
    for (const { station, issued, valid, foreca, consensus, rain, temperature } of pairs) {
      remove.run(station, issued, valid)
      if (temperature <= COLD_GAUGE_CELSIUS) continue
      const wet = Number(rain >= WET_HOUR_MM)
      add.run(station, monthOf(valid), leadBucket((valid - issued) / HOUR), wet, (foreca - wet) ** 2, (consensus - wet) ** 2)
    }
  }, 'IMMEDIATE')
}

export function probabilityReport(db: BenchmarkDb, { station, month }: { station: string | null; month: string | null }) {
  const totals = db.prepare(`
    SELECT bucket, SUM(n) AS n, SUM(wet) AS wet, SUM(foreca_sq) AS foreca, SUM(consensus_sq) AS consensus
    FROM probability_score WHERE station = COALESCE(?, station) AND month = COALESCE(?, month)
    GROUP BY bucket
  `).all(station, month) as unknown as { bucket: number; n: number; wet: number; foreca: number; consensus: number }[]
  return HORIZON_GROUPS.flatMap(({ id, buckets }) => {
    const rows = totals.filter((row) => buckets.includes(row.bucket))
    const sum = (key: 'n' | 'wet' | 'foreca' | 'consensus') => rows.reduce((total, row) => total + row[key], 0)
    const n = sum('n')
    return n ? [{ id, n, wet: sum('wet'), foreca: sum('foreca') / n, consensus: sum('consensus') / n }] : []
  })
}
