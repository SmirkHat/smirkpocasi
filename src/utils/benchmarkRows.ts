import type { BenchmarkReport, BenchmarkSource, TargetReport } from '../hooks/useBenchmark'
import type { BenchmarkField } from '../server/benchmark/config'
import { MIN_PAIRS_TO_PLOT } from './benchmarkFormat'

/** Apart from the charts, so that the page can tell whether there is anything to draw before their library arrives. */
function plottedValue(field: BenchmarkField, stats: BenchmarkSource['curve'][number]['stats']) {
  if (stats.n < MIN_PAIRS_TO_PLOT) return null
  return field === 'rain' ? stats.ets : stats.mae
}

export function leadChartRows(report: BenchmarkReport, field: BenchmarkField) {
  const used = report.buckets.filter((bucket) =>
    report.sources.some((source) => source.curve.some((point) => point.bucket === bucket.id && point.stats.n >= MIN_PAIRS_TO_PLOT)),
  )
  return used.map((bucket) => {
    const row: Record<string, string | number | null> = { label: bucket.label }
    for (const source of report.sources) {
      const point = source.curve.find((candidate) => candidate.bucket === bucket.id)
      row[source.id] = point ? plottedValue(field, point.stats) : null
    }
    return row
  })
}

export function rowsByLead(series: TargetReport['series']) {
  const rows = new Map<number, Record<string, number>>()
  for (const entry of series) {
    for (const point of entry.points) {
      const row = rows.get(point.leadHours) ?? { leadHours: point.leadHours }
      row[entry.id] = point.value
      rows.set(point.leadHours, row)
    }
  }
  return [...rows.values()].sort((a, b) => b.leadHours - a.leadHours)
}
