import { PROVIDERS } from '../../config/providers'
import { CANDIDATE_SOURCES, isRangeEdge, restrictedCandidateIds } from './candidates'
import { probabilityReport } from './probability'
import {
  DERIVED_SOURCE_NAMES,
  HORIZON_GROUPS,
  LEAD_BUCKETS,
  MISREAD_FIELDS,
  MIN_USEFUL_ETS,
  RAIN_WINDOW_HOURS,
  SLOVAK_STATION_IDS,
  SOURCE_CONSENSUS_OPEN,
  STATIONS,
  TOLERANCE,
  isOpenSource,
} from './config'
import type { BenchmarkDataset, BenchmarkField } from './config'
import { emptyCounts, observedRainWindow } from './scoring'
import type { ScoreCell, ScoreCounts } from './scoring'
import { getMeta, misreadUntil, readScores } from './store'
import type { BenchmarkDb } from './store'
import type { HourlyObservation } from './truth'

const MIN_PAIRS_PER_BUCKET = 30
const SECONDS_PER_DAY = 86_400

function addCounts(total: ScoreCounts, cell: ScoreCounts) {
  total.n += cell.n
  total.sumAbs += cell.sumAbs
  total.sumErr += cell.sumErr
  total.sumSq += cell.sumSq
  total.within += cell.within
  total.hits += cell.hits
  total.misses += cell.misses
  total.falseAlarms += cell.falseAlarms
  total.correctNegatives += cell.correctNegatives
}

function equitableThreatScore({ hits, misses, falseAlarms, correctNegatives }: ScoreCounts) {
  const total = hits + misses + falseAlarms + correctNegatives
  if (!total) return null
  const byChance = ((hits + falseAlarms) * (hits + misses)) / total
  const denominator = hits + misses + falseAlarms - byChance
  return denominator > 0 ? (hits - byChance) / denominator : null
}

function ratio(part: number, whole: number) {
  return whole > 0 ? part / whole : null
}

export function statistics(counts: ScoreCounts) {
  const { n, sumAbs, sumErr, sumSq, within, hits, misses, falseAlarms } = counts
  return {
    n,
    mae: ratio(sumAbs, n),
    bias: ratio(sumErr, n),
    rmse: n > 0 ? Math.sqrt(sumSq / n) : null,
    withinShare: ratio(within, n),
    ets: equitableThreatScore(counts),
    hitRate: ratio(hits, hits + misses),
    falseAlarmRatio: ratio(falseAlarms, hits + falseAlarms),
    frequencyBias: ratio(hits + falseAlarms, hits + misses),
  }
}

function sourceName(id: string) {
  return DERIVED_SOURCE_NAMES[id] ?? [...PROVIDERS, ...CANDIDATE_SOURCES].find((source) => source.id === id)?.name ?? id
}

function isRestricted(id: string) {
  if (restrictedCandidateIds.includes(id)) return true
  const provider = PROVIDERS.find((candidate) => candidate.id === id)
  return Boolean(provider) && !isOpenSource(provider as { id: string })
}

/**
 * Sources are not sampled alike: commercial ones run at two stations only, and those errors differ
 * from a mountain station's. So each source is compared only on the station-months and leads it has.
 */
export function relativeToReference(cells: ScoreCell[], reference: ScoreCell[]) {
  const referenceByCell = new Map(reference.map((cell) => [`${cell.month}|${cell.station}|${cell.bucket}`, cell]))
  let own = 0
  let theirs = 0
  for (const cell of cells) {
    const match = referenceByCell.get(`${cell.month}|${cell.station}|${cell.bucket}`)
    if (!match?.n) continue
    own += cell.sumAbs
    theirs += (match.sumAbs / match.n) * cell.n
  }
  return theirs > 0 ? own / theirs - 1 : null
}

/** How far ahead the source stays useful, walking outward until a bucket misses the limit or has too little data. */
export function usefulHorizon(field: BenchmarkField, curve: { bucket: number; stats: ReturnType<typeof statistics> }[]) {
  let horizon = 0
  for (const { bucket, stats } of curve) {
    if (stats.n < MIN_PAIRS_PER_BUCKET) {
      if (field === 'rain' && bucket <= 6) continue
      break
    }
    const good =
      field === 'rain' ? (stats.ets ?? -1) >= MIN_USEFUL_ETS : (stats.mae ?? Infinity) <= TOLERANCE[field]
    if (!good) break
    horizon = bucket
  }
  return horizon
}

function availability(db: BenchmarkDb, station: string | null, field: BenchmarkField) {
  const czechStations = STATIONS.filter((candidate) => !SLOVAK_STATION_IDS.has(candidate.id)).map(
    (candidate) => candidate.id,
  )
  const where = station ? 'WHERE station = ?' : `WHERE station IN (${czechStations.map(() => '?').join(',')})`
  const params = station ? [station] : czechStations
  // Their old results are set aside, so the days before that must not earn the new ones a rank.
  const misread = Object.keys(MISREAD_FIELDS).filter((source) => MISREAD_FIELDS[source].includes(field))
  const rows = db
    .prepare(
      `SELECT source, COUNT(*) AS attempts, SUM(delivered) AS delivered, MAX(reach_hours) AS reach,
              COUNT(DISTINCT CASE WHEN issued > ? OR source NOT IN (${misread.map(() => '?').join(',')}) THEN issued / ${SECONDS_PER_DAY} END) AS days
       FROM snapshot ${where} GROUP BY source`,
    )
    .all(misreadUntil(db), ...misread, ...params) as unknown as { source: string; attempts: number; delivered: number; reach: number | null; days: number }[]
  return new Map(rows.map((row) => [row.source, row]))
}

/**
 * First snapshot whose consensus was made the present way. That way came in the same version as the fix of the misread
 * sources, so their marker ends the old one. Null when the file has nothing older, or nothing newer yet.
 */
function consensusChangedAt(db: BenchmarkDb) {
  const lastOfOld = misreadUntil(db)
  if (!lastOfOld) return null
  const { first } = db.prepare('SELECT MIN(issued) AS first FROM snapshot WHERE issued > ?').get(lastOfOld) as { first: number | null }
  return first
}

function collectionStatus(db: BenchmarkDb) {
  const span = db.prepare('SELECT MIN(issued) AS first, MAX(issued) AS last, COUNT(DISTINCT issued) AS snapshots FROM snapshot').get() as {
    first: number | null
    last: number | null
    snapshots: number
  }
  const live = db.prepare("SELECT COALESCE(SUM(n), 0) AS pairs FROM score WHERE dataset = 'live'").get() as { pairs: number }
  const archive = db.prepare("SELECT COALESCE(SUM(n), 0) AS pairs FROM score WHERE dataset = 'archive'").get() as { pairs: number }
  return {
    firstSnapshot: span.first,
    lastSnapshot: span.last,
    snapshots: span.snapshots,
    livePairs: live.pairs,
    archivePairs: archive.pairs,
    consensusChangedAt: consensusChangedAt(db),
    lastRun: getMeta(db, 'last_run'),
    lastErrors: JSON.parse(getMeta(db, 'last_errors') ?? '[]') as string[],
  }
}

export function benchmarkReport(
  db: BenchmarkDb,
  filter: { dataset: BenchmarkDataset; field: BenchmarkField; station: string | null; month: string | null },
) {
  const cells = readScores(db, filter)
  // The page's headline ranking answers what a Czech visitor gets, so without a station filter
  // the Slovak stations only show up when picked one by one.
  const scoped = filter.station ? cells : cells.filter((cell) => !SLOVAK_STATION_IDS.has(cell.station))
  const reference = scoped.filter((cell) => cell.source === SOURCE_CONSENSUS_OPEN)
  const bySource = new Map<string, ScoreCell[]>()
  for (const cell of scoped) {
    if (isRangeEdge(cell.source)) continue
    const list = bySource.get(cell.source) ?? []
    list.push(cell)
    bySource.set(cell.source, list)
  }
  const snapshots = filter.dataset === 'live' ? availability(db, filter.station, filter.field) : new Map()

  const summarize = (list: ScoreCell[]) => {
    const total = emptyCounts()
    list.forEach((cell) => addCounts(total, cell))
    return { ...statistics(total), vsReference: relativeToReference(list, reference) }
  }

  const sources = [...bySource.entries()].map(([id, sourceCells]) => {
    const curve = LEAD_BUCKETS.flatMap(({ id: bucket }) => {
      const inBucket = sourceCells.filter((cell) => cell.bucket === bucket)
      return inBucket.length ? [{ bucket, stats: summarize(inBucket) }] : []
    })
    const snapshot = snapshots.get(id)
    return {
      id,
      name: sourceName(id),
      restricted: isRestricted(id),
      groups: Object.fromEntries(
        HORIZON_GROUPS.map(({ id: group, buckets }) => [
          group,
          summarize(sourceCells.filter((cell) => buckets.includes(cell.bucket))),
        ]),
      ),
      curve,
      horizonHours: usefulHorizon(filter.field, curve),
      reachHours: snapshot?.reach ?? Math.max(...curve.map((point) => point.bucket)),
      availability: snapshot ? ratio(snapshot.delivered, snapshot.attempts) : null,
      days: snapshot?.days ?? null,
    }
  })

  const unavailable = [...snapshots.entries()]
    .filter(([id, snapshot]) => !snapshot.delivered && !bySource.has(id))
    .map(([id]) => sourceName(id))

  const liveRain = filter.dataset === 'live' && filter.field === 'rain'
  const probabilityMonths = liveRain
    ? db.prepare('SELECT DISTINCT month FROM probability_score WHERE station = COALESCE(?, station)').all(filter.station)
    : []
  const months = [...new Set([...scoped.map((cell) => cell.month), ...probabilityMonths.map((row) => String(row.month))])].sort().reverse()

  return {
    enabled: true,
    filter,
    status: collectionStatus(db),
    probability: liveRain ? probabilityReport(db, filter) : [],
    stations: STATIONS.map(({ id, name }) => ({
      id,
      name,
      country: (SLOVAK_STATION_IDS.has(id) ? 'sk' : 'cz') as 'sk' | 'cz',
    })),
    months,
    buckets: LEAD_BUCKETS,
    groups: HORIZON_GROUPS.map(({ id, label }) => ({ id, label })),
    sources,
    unavailable,
    generatedAt: new Date().toISOString(),
  }
}

/** Rain forecasts are six-hour totals, so the measured side has to be one as well. */
function observedForTarget(db: BenchmarkDb, filter: { station: string; valid: number; field: BenchmarkField }) {
  const rows = db
    .prepare('SELECT valid, temperature, wind, rain FROM observation WHERE station = ? AND valid BETWEEN ? AND ?')
    .all(filter.station, filter.valid - RAIN_WINDOW_HOURS * 3600, filter.valid) as unknown as (HourlyObservation & { valid: number })[]
  const byHour = new Map(rows.map((row) => [row.valid, row]))
  if (filter.field === 'rain') return observedRainWindow((hour) => byHour.get(hour), filter.valid)
  return byHour.get(filter.valid)?.[filter.field] ?? null
}

/** What each open source said about one hour, issue by issue. Commercial raw values stay out of this public view. */
export function targetReport(db: BenchmarkDb, filter: { station: string; valid: number; field: BenchmarkField }) {
  const column = filter.field
  const rows = db
    .prepare(`SELECT source, issued, ${column} AS value FROM forecast WHERE station = ? AND valid = ? AND ${column} IS NOT NULL ORDER BY issued`)
    .all(filter.station, filter.valid) as unknown as { source: string; issued: number; value: number }[]
  const series = new Map<string, { id: string; name: string; points: { leadHours: number; value: number }[] }>()
  for (const row of rows) {
    if (isRestricted(row.source)) continue
    let entry = series.get(row.source)
    if (!entry) {
      entry = { id: row.source, name: sourceName(row.source), points: [] }
      series.set(row.source, entry)
    }
    entry.points.push({ leadHours: Math.round((filter.valid - row.issued) / 3600), value: row.value })
  }
  return { valid: filter.valid, station: filter.station, field: filter.field, observed: observedForTarget(db, filter), series: [...series.values()] }
}
