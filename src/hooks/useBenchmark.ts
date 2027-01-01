import { useEffect, useRef } from 'react'
import { loadAnswer } from '@/lib/answers'
import { benchmarkPath, type BenchmarkFilter } from '@/lib/pageRequests'
import { whenIdle } from '../utils/whenIdle'
import type { benchmarkReport, targetReport } from '../server/benchmark/report'
import type { BenchmarkField } from '../server/benchmark/config'
import { useAnswer } from './useAnswer'

export type BenchmarkReport = ReturnType<typeof benchmarkReport>
export type BenchmarkSource = BenchmarkReport['sources'][number]
export type BenchmarkStats = BenchmarkSource['groups'][string]
export type TargetReport = ReturnType<typeof targetReport>

type Disabled = { enabled: false; error?: string | null }

const DAY_MS = 24 * 60 * 60 * 1000
const FIELDS: BenchmarkField[] = ['temperature', 'rain', 'wind']

/** While another report loads, the last one stays; `isOutdated` says that it answers an earlier question. */
function useLastAnswer<T>(path: string, keep: boolean) {
  const answer = useAnswer<T>(path, { keep, maxAgeMs: DAY_MS })
  const last = useRef<T | null>(null)
  if (answer.data) last.current = answer.data
  const data = answer.data ?? (answer.error ? null : last.current)
  return { data, loading: answer.loading, error: answer.error, isOutdated: answer.data === null && data !== null }
}

export function useBenchmark(filter: BenchmarkFilter) {
  const isWhole = !filter.station && !filter.month
  const answer = useLastAnswer<BenchmarkReport | Disabled>(benchmarkPath(filter), isWhole && filter.dataset === 'live')
  const isReady = answer.data?.enabled === true && !answer.isOutdated
  const { dataset, station, month } = filter

  // The other quantities are one tap away, and each is some ten kilobytes.
  useEffect(() => {
    if (isReady) whenIdle(() => FIELDS.forEach((field) => void loadAnswer(benchmarkPath({ dataset, field, station, month }), { keep: isWhole && dataset === 'live' })))
  }, [dataset, isReady, isWhole, month, station])

  return answer
}

export function useBenchmarkTarget({ station, valid, field }: { station: string; valid: number; field: BenchmarkField }) {
  return useLastAnswer<TargetReport>(`/api/benchmark?${new URLSearchParams({ view: 'target', station, valid: String(valid), field })}`, false)
}
