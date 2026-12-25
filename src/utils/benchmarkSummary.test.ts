import { describe, expect, it } from 'vitest'
import type { BenchmarkSource, BenchmarkStats } from '../hooks/useBenchmark'
import { benchmarkSummary, hasEnoughData, rankedSources } from './benchmarkSummary'

const groups = [{ id: 'short', label: 'Do 24 h' }, { id: 'long', label: '3–7 dní' }]

function source(id: string, stats: Partial<BenchmarkStats>, extra: Partial<BenchmarkSource> = {}) {
  const group = { n: 5000, mae: 1, ets: null, vsReference: 0, ...stats }
  return { id, name: id, days: 55, restricted: false, groups: { short: group, long: group }, ...extra } as unknown as BenchmarkSource
}

const summary = (sources: BenchmarkSource[], field: 'temperature' | 'wind' | 'rain' = 'temperature', group = 'short') =>
  benchmarkSummary({ sources, groups } as never, field, group)

const own = source('consensus', { mae: 0.79, vsReference: -0.007 })
const open = source('consensus_open', { mae: 0.91 })
const yesterday = source('persistence', { mae: 2.2, vsReference: 1.4 })

describe('benchmarkSummary', () => {
  it('names the best source and how far behind the consensus is', () => {
    const best = source('Weather.com', { mae: 0.74, vsReference: -0.07 }, { restricted: true })
    expect(summary([yesterday, open, own, best])).toBe(
      'Do 24 h předem je v teplotě nejpřesnější Weather.com (průměrná chyba 0,74 °C, jen na 2 stanicích). ' +
        'Konsenzus SmirkPočasí je 2. z 3, s chybou o 7 % větší.',
    )
  })

  it('says so when the consensus wins', () => {
    expect(summary([open, source('consensus', { mae: 6.1, vsReference: -0.05 }), source('ICON', { vsReference: 0.1 })], 'wind', 'long')).toBe(
      '3–7 dní předem je ve větru nejpřesnější konsenzus SmirkPočasí (průměrná chyba 6,1 km/h, jen na 2 stanicích).',
    )
  })

  it('does not pick a winner by chance', () => {
    const [a, b] = [source('ICON', { mae: 0.88, vsReference: -0.03 }), source('Open-Meteo', { mae: 0.88, vsReference: -0.0295 })]
    expect(summary([own, open, b, a])).toBe(
      'Do 24 h předem jsou v teplotě nejpřesnější ICON a Open-Meteo (průměrná chyba 0,88 °C). Konsenzus SmirkPočasí je 3. z 4, s chybou o 2 % větší.',
    )
  })

  it('uses ETS for rain and the open consensus where there is no other', () => {
    expect(summary([source('ICON', { ets: 0.45 }), source('consensus_open', { ets: 0.42 }), source('GFS', { ets: 0.2 })], 'rain')).toBe(
      'Do 24 h předem je v dešti nejpřesnější ICON (ETS 0,45). Konsenzus otevřených zdrojů je 2. z 3, ETS 0,42.',
    )
  })

  it('leaves out sources without enough data and the naive estimate', () => {
    const lucky = source('Nováček', { vsReference: -0.5 }, { days: 3 })
    const rare = source('Vzácný', { vsReference: -0.4, n: 20 })
    expect(summary([lucky, rare, yesterday, open, own])).toContain('konsenzus SmirkPočasí')
    expect(summary([lucky, rare, yesterday, own])).toBeNull()
    expect(summary([])).toBeNull()
  })
})

describe('rankedSources', () => {
  it('puts sources without enough data last', () => {
    const lucky = source('Nováček', { vsReference: -0.5 }, { days: 3 })
    const silent = source('Mlčí', { n: 0 })
    const ranked = rankedSources([lucky, silent, open, own], 'temperature', 'short')
    expect(ranked.map(({ id }) => id)).toEqual(['consensus', 'consensus_open', 'Nováček'])
    expect(ranked.map((entry) => hasEnoughData(entry, 'short'))).toEqual([true, true, false])
  })
})
