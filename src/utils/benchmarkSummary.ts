import type { BenchmarkReport, BenchmarkSource } from '../hooks/useBenchmark'
import type { BenchmarkField } from '../server/benchmark/config'
import {
  BASELINE_SOURCE,
  FIELD_META,
  FULL_CONSENSUS_SOURCE,
  MIN_DAYS_FOR_RANK,
  MIN_PAIRS_FOR_RANK,
  REFERENCE_SOURCE,
  formatNumber,
} from './benchmarkFormat'

export function hasEnoughData(source: BenchmarkSource, group: string) {
  return source.groups[group].n >= MIN_PAIRS_FOR_RANK && (source.days === null || source.days >= MIN_DAYS_FOR_RANK)
}

function sortKey(source: BenchmarkSource, field: BenchmarkField, group: string) {
  const { ets, vsReference, mae } = source.groups[group]
  if (field === 'rain') return -(ets ?? -Infinity)
  return vsReference ?? mae ?? Infinity
}

/** Sources without enough data go last, whatever their numbers happen to say so far. */
export function rankedSources(sources: BenchmarkSource[], field: BenchmarkField, group: string) {
  return sources
    .filter((source) => source.groups[group].n > 0)
    .sort(
      (a, b) =>
        Number(hasEnoughData(b, group)) - Number(hasEnoughData(a, group)) || sortKey(a, field, group) - sortKey(b, field, group),
    )
}

/** Below one percent the order of two sources is chance. */
const SAME_ERROR = 0.01
const SAME_ETS = 0.005
const MAX_LEADERS = 3

/**
 * How much bigger the error of one source is than that of another. Both are measured against the same reference
 * on their own stations, so this holds even for sources that were never tested at the same place.
 */
function excessError(source: BenchmarkSource, best: BenchmarkSource, group: string) {
  const [own, least] = [source.groups[group].vsReference, best.groups[group].vsReference]
  return own == null || least == null ? null : (1 + own) / (1 + least) - 1
}

function isAsGood(source: BenchmarkSource, best: BenchmarkSource, field: BenchmarkField, group: string) {
  if (source === best) return true
  if (field === 'rain') return (best.groups[group].ets ?? 0) - (source.groups[group].ets ?? 0) < SAME_ETS
  const excess = excessError(source, best, group)
  return excess != null && excess < SAME_ERROR
}

function ownName(source: BenchmarkSource) {
  if (source.id === FULL_CONSENSUS_SOURCE) return 'konsenzus SmirkPočasí'
  return source.id === REFERENCE_SOURCE ? 'konsenzus otevřených zdrojů' : source.name
}

function joinNames(names: string[]) {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} a ${names.at(-1)}`
}

/** Who predicts best at the chosen distance and where the consensus of this app stands. Everything comes from the report. */
export function benchmarkSummary(report: Pick<BenchmarkReport, 'sources' | 'groups'>, field: BenchmarkField, group: string): string | null {
  const ranked = rankedSources(report.sources, field, group).filter(
    (source) => source.id !== BASELINE_SOURCE && hasEnoughData(source, group),
  )
  const best = ranked[0]
  const distance = report.groups.find((entry) => entry.id === group)?.label
  if (!best || ranked.length < 2 || !distance) return null

  const leaders = ranked.filter((source) => isAsGood(source, best, field, group)).slice(0, MAX_LEADERS)
  const verb = leaders.length > 1 ? 'jsou' : 'je'
  const what = { temperature: 'v teplotě', wind: 've větru', rain: 'v dešti' }[field]
  const { ets, mae } = best.groups[group]
  const { unit } = FIELD_META[field]
  const score = field === 'rain' ? `ETS ${formatNumber(ets, 2)}` : `průměrná chyba ${formatNumber(mae, field === 'wind' ? 1 : 2)} ${unit}`
  // The full consensus needs the commercial sources, so it is measured only where they are.
  const few = leaders.length === 1 && (best.restricted || best.id === FULL_CONSENSUS_SOURCE) ? ', jen na 2 stanicích' : ''
  const first = `${distance} předem ${verb} ${what} nejpřesnější ${joinNames(leaders.map(ownName))} (${score}${few}).`

  // The archive has no commercial sources, so the only consensus there is the open one.
  const own = ranked.find((source) => source.id === FULL_CONSENSUS_SOURCE) ?? ranked.find((source) => source.id === REFERENCE_SOURCE)
  if (!own || leaders.includes(own)) return first

  const place = `${ranked.indexOf(own) + 1}. z ${ranked.length}`
  const excess = excessError(own, best, group)
  const gap = field === 'rain' ? `ETS ${formatNumber(own.groups[group].ets, 2)}` : excess == null ? null : `s chybou o ${Math.round(excess * 100)} % větší`
  const name = ownName(own)
  return `${first} ${name.charAt(0).toUpperCase()}${name.slice(1)} je ${place}${gap ? `, ${gap}` : ''}.`
}
