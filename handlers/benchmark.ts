import { BENCHMARK_FIELDS, STATIONS } from '../src/server/benchmark/config'
import type { BenchmarkDataset, BenchmarkField } from '../src/server/benchmark/config'

const SECONDS_PER_HOUR = 3600
const FIRST_MONTH = '2025-01'

function pickField(value: unknown): BenchmarkField {
  return BENCHMARK_FIELDS.includes(value as BenchmarkField) ? (value as BenchmarkField) : 'temperature'
}

function pickStation(value: unknown) {
  return STATIONS.some((station) => station.id === value) ? String(value) : null
}

/** The archive holds twelve months and live scores began in 2026, so older ones and the future are typing errors. */
function pickMonth(value: unknown) {
  const month = String(value)
  const isKnown = /^\d{4}-\d{2}$/.test(month) && month >= FIRST_MONTH && month <= new Date(Date.now()).toISOString().slice(0, 7)
  return isKnown ? month : null
}

/** What a request asks for once unknown values are replaced. Two requests with the same question get the same answer. */
export function benchmarkQuestion(query: Record<string, string>) {
  const question = {
    dataset: (query.dataset === 'archive' ? 'archive' : 'live') as BenchmarkDataset,
    field: pickField(query.field),
    station: pickStation(query.station),
  }
  if (query.view === 'target') return { ...question, view: 'target' as const, valid: Number(query.valid) }
  return { ...question, view: 'report' as const, month: pickMonth(query.month) }
}

export default async function handler(req, res) {
  if (!process.env.BENCHMARK_DATA_DIR) {
    res.setHeader('Cache-Control', 'public, s-maxage=300')
    return res.status(200).json({ enabled: false })
  }

  // Loaded on demand so hosts without the benchmark never pull the whole provider fan-in into this route.
  const { benchmarkDatabase, ensureBenchmarkRunning } = await import('../src/server/benchmark/collector')
  ensureBenchmarkRunning()
  const { db, startError } = benchmarkDatabase()
  if (!db) {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).json({ enabled: false, error: startError })
  }

  const { benchmarkReport, targetReport } = await import('../src/server/benchmark/report')
  const question = benchmarkQuestion(req.query)
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')

  if (question.view === 'target') {
    const { field, valid } = question
    if (!Number.isInteger(valid) || valid % SECONDS_PER_HOUR !== 0) {
      return res.status(400).json({ error: 'Parametr valid musí být celá hodina v epoch sekundách.' })
    }
    return res.status(200).json(targetReport(db, { station: question.station ?? STATIONS[0].id, valid, field }))
  }

  const { dataset, field, station, month } = question
  return res.status(200).json(benchmarkReport(db, { dataset, field, station, month }))
}
