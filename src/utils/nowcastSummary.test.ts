import { describe, expect, it } from 'vitest'
import { nowcastSummary } from './chartAdapters'

describe('nowcast sentence', () => {
  function strip(rates: number[]) {
    const start = Date.parse('2026-12-24T22:20:00+01:00')
    return rates.map((precip, step) => {
      const time = new Date(start + step * 10 * 60 * 1000)
      return { precip, time, label: `${22 + Math.floor((20 + step * 10) / 60)}:${String((20 + step * 10) % 60).padStart(2, '0')}` }
    })
  }

  it('does not promise dry weather when rain starts later in the same strip', () => {
    expect(nowcastSummary(strip([0, 0, 0, 0, 1.2, 3, 3, 2, 1, 0]))).toBe('Srážky čekáme od 23:00.')
  })

  it('promises dry weather only as far as the strip reaches', () => {
    expect(nowcastSummary(strip(Array(10).fill(0)))).toBe('Do 23:50 nečekáme srážky.')
  })

  it('tells heavy rain from a passing shower', () => {
    expect(nowcastSummary(strip(Array(10).fill(2)))).toBe('Pozor, v nejbližší době bude pršet.')
    expect(nowcastSummary(strip([0.3, 0.2, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('Možné slabé přeháňky.')
  })
})
