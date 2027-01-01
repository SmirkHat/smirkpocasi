import { describe, expect, it } from 'vitest'
import type { BenchmarkSource, BenchmarkStats } from '../hooks/useBenchmark'
import { gapText, standing, standingText } from './benchmarkStanding'
import { hasEnoughData, rankedSources } from './benchmarkSummary'

const groups = [{ id: 'short', label: 'Do 24 h' }, { id: 'long', label: '3–7 dní' }]

function source(id: string, stats: Partial<BenchmarkStats>, extra: Partial<BenchmarkSource> = {}) {
  const group = { n: 5000, mae: 1, ets: null, vsReference: 0, ...stats }
  return { id, name: id, days: 55, restricted: false, groups: { short: group, long: group }, ...extra } as unknown as BenchmarkSource
}

const own = source('consensus', { mae: 0.79, vsReference: -0.007 })
const open = source('consensus_open', { mae: 0.91 })
const yesterday = source('persistence', { mae: 2.2, vsReference: 1.4 })

const place = (sources: BenchmarkSource[], field: 'temperature' | 'wind' | 'rain' = 'temperature', group = 'short') => standing(sources, field, group)
const text = (sources: BenchmarkSource[], field: 'temperature' | 'wind' | 'rain' = 'temperature', group = groups[0]) =>
  standingText(place(sources, field, group.id)!, field, group).replaceAll('\u00a0', ' ')

describe('the standing of this app', () => {
  const best = source('Weather.com', { mae: 0.74, vsReference: -0.07 }, { restricted: true })

  it('counts the app once, and compares errors through the common reference', () => {
    const { own: ours, rank, ranked, gaps } = place([yesterday, open, own, best])!
    expect({ id: ours.id, rank, of: ranked.length }).toEqual({ id: 'consensus', rank: 2, of: 2 })
    // Its plain error is measured elsewhere: 0.74 against 0.79 would say six percent too, but only by chance.
    expect(gaps.get('Weather.com')).toBeCloseTo(0.93 / 0.993 - 1)
    expect(gapText(gaps.get('Weather.com'), 'temperature')).toBe('−6\u00a0%')
    expect(gapText(gaps.get('persistence'), 'temperature')).toBe('+142\u00a0%')
  })

  it('says how far the best one is ahead', () => {
    expect(text([yesterday, open, own, best])).toBe('Průměrná chyba teploty do 24 h předem je 0,8 °C. Nejlepší Weather.com ji má o 6 % menší.')
  })

  it('says how far the next one is behind when the app leads', () => {
    expect(text([source('consensus', { mae: 6.1, vsReference: -0.05 }), source('ICON', { vsReference: 0.1 })], 'wind', groups[1])).toBe(
      'Průměrná chyba větru 3–7 dní předem je 6,1 km/h. Druhý ICON ji má o 16 % větší.',
    )
  })

  it('does not make a difference out of chance', () => {
    expect(text([own, source('ICON', { vsReference: -0.0075 })])).toContain('Stejně přesný je ICON.')
    expect(gapText(0.004, 'temperature')).toBe('stejně')
  })

  it('takes more hits of rain for better, and the open forecast where there is no other', () => {
    const rain = [source('ICON', { ets: 0.45 }), source('consensus_open', { ets: 0.42 }), source('GFS', { ets: 0.21 })]
    expect(text(rain, 'rain')).toContain('je ETS 0,42, kde 1 je dokonalá předpověď a 0 náhodný tip. Nejlepší ICON ji má o 7 % vyšší.')
    expect(gapText(place(rain, 'rain')!.gaps.get('GFS'), 'rain')).toBe('−50\u00a0%')
  })

  it('leaves out sources without enough data and the naive estimate', () => {
    const lucky = source('Nováček', { vsReference: -0.5 }, { days: 3 })
    const rare = source('Vzácný', { vsReference: -0.4, n: 20 })
    expect(place([lucky, rare, yesterday, own, best])!.ranked.map(({ id }) => id)).toEqual(['Weather.com', 'consensus'])
    expect(place([lucky, rare, yesterday, own])).toBeNull()
    expect(place([])).toBeNull()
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
