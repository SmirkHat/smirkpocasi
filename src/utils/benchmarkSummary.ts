import type { BenchmarkSource } from '../hooks/useBenchmark'
import type { BenchmarkField } from '../server/benchmark/config'
import { MIN_DAYS_FOR_RANK, MIN_PAIRS_FOR_RANK } from './benchmarkFormat'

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
