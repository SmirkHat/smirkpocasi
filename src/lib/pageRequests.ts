import type { BenchmarkDataset, BenchmarkField } from '../server/benchmark/config'

export type BenchmarkFilter = { dataset: BenchmarkDataset; field: BenchmarkField; station: string; month: string }

export const AIR_MAP_PATH = '/api/air-quality'

export function benchmarkPath({ dataset, field, station, month }: BenchmarkFilter) {
  const params = new URLSearchParams({ dataset, field })
  if (station) params.set('station', station)
  if (month) params.set('month', month)
  return `/api/benchmark?${params}`
}

/** What each page opens with: asked for by the head script, by a hover or a touch of its link, and by the page itself. */
export const PAGE_REQUESTS: Record<string, string> = {
  '/benchmark': benchmarkPath({ dataset: 'live', field: 'temperature', station: '', month: '' }),
  '/ovzdusi': AIR_MAP_PATH,
}
