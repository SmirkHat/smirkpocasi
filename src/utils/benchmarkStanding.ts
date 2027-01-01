import type { BenchmarkReport, BenchmarkSource } from '../hooks/useBenchmark'
import type { BenchmarkField } from '../server/benchmark/config'
import { BASELINE_SOURCE, FIELD_META, FULL_CONSENSUS_SOURCE, REFERENCE_SOURCE, formatNumber } from './benchmarkFormat'
import { hasEnoughData, rankedSources } from './benchmarkSummary'

/** Below one percent the order of two sources is chance. */
const SAME = 0.01
const ERROR_DIGITS = { temperature: 1, wind: 1, rain: 2 } as const

export type Standing = {
  own: BenchmarkSource
  rank: number
  /** From the best, with this app among them once. */
  ranked: BenchmarkSource[]
  /** How much worse than this app each is, as a part: 0.1 is an error a tenth bigger, or a tenth fewer hits of rain. */
  gaps: Map<string, number | null>
}

function gapTo(own: BenchmarkSource, source: BenchmarkSource, field: BenchmarkField, group: string) {
  const [ours, theirs] = [own.groups[group], source.groups[group]]
  if (field === 'rain') return ours.ets > 0 && theirs.ets !== null ? 1 - theirs.ets / ours.ets : null
  // Both are measured against one reference, each on its own stations, so plain errors must not be compared.
  return ours.vsReference === null || theirs.vsReference === null ? null : (1 + theirs.vsReference) / (1 + ours.vsReference) - 1
}

/**
 * Where this app stands among the sources. It is measured twice: as the page shows it, with commercial sources and so only
 * where those are measured too, and from open sources alone. The second one stands in where the first has no data.
 */
export function standing(sources: BenchmarkSource[], field: BenchmarkField, group: string): Standing | null {
  const counted = rankedSources(sources, field, group).filter((source) => source.id !== BASELINE_SOURCE && hasEnoughData(source, group))
  const own = [FULL_CONSENSUS_SOURCE, REFERENCE_SOURCE].map((id) => counted.find((source) => source.id === id)).find(Boolean)
  if (!own) return null
  const isOther = ({ id }: BenchmarkSource) => id !== own.id && (id === FULL_CONSENSUS_SOURCE || id === REFERENCE_SOURCE)
  const ranked = counted.filter((source) => !isOther(source))
  if (ranked.length < 2) return null
  return { own, rank: ranked.indexOf(own) + 1, ranked, gaps: new Map(sources.map((source) => [source.id, gapTo(own, source, field, group)])) }
}

export function scoreText(source: BenchmarkSource, field: BenchmarkField, group: string) {
  const { ets, mae } = source.groups[group]
  return field === 'rain' ? `ETS ${formatNumber(ets, 2)}` : `${formatNumber(mae, ERROR_DIGITS[field])}\u00a0${FIELD_META[field].unit}`
}

const percent = (share: number) => `${Math.max(1, Math.round(Math.abs(share) * 100))}\u00a0%`

/** The standing in a sentence, the same for eyes and ears. */
export function standingText({ own, ranked, gaps, rank }: Standing, field: BenchmarkField, group: BenchmarkReport['groups'][number]) {
  const when = group.label.replace(/^Do/, 'do')
  const score = scoreText(own, field, group.id)
  const first = field === 'rain'
    ? `Trefa deště ${when} předem je ${score}, kde 1 je dokonalá předpověď a 0 náhodný tip.`
    : `Průměrná chyba ${field === 'wind' ? 'větru' : 'teploty'} ${when} předem je ${score}.`
  const rival = ranked[rank === 1 ? 1 : 0]
  const gap = gaps.get(rival.id)
  if (gap === null || gap === undefined) return first
  if (Math.abs(gap) < SAME) return `${first} Stejně přesný je ${rival.name}.`
  const than = field === 'rain' ? (gap > 0 ? 'nižší' : 'vyšší') : gap > 0 ? 'větší' : 'menší'
  return rank === 1 ? `${first} Druhý ${rival.name} ji má o ${percent(gap)} ${than}.` : `${first} Nejlepší ${rival.name} ji má o ${percent(gap)} ${than}.`
}

export function gapText(gap: number | null | undefined, field: BenchmarkField) {
  if (gap === null || gap === undefined) return '—'
  if (Math.abs(gap) < SAME) return 'stejně'
  // A bigger error and fewer hits are both worse, yet one grows and the other falls.
  const isPlus = field === 'rain' ? gap < 0 : gap > 0
  return `${isPlus ? '+' : '−'}${percent(gap)}`
}
