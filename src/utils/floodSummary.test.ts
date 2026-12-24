import { describe, expect, it } from 'vitest'
import { floodSummary } from './floodSummary'

const calm = { name: 'Praha - Nusle', floodLevel: 0, spa1: 120 }
const unknown = { name: 'Praha - Výtoň', floodLevel: 0, spa1: null }

describe('floodSummary', () => {
  it('counts only stations that have flood thresholds', () => {
    expect(floodSummary([calm, unknown, calm])).toBe('Žádná z nejbližších stanic teď nehlásí povodňový stupeň (hodnocené stanice: 2).')
  })

  it('stays silent when no station can tell', () => {
    expect(floodSummary([unknown])).toBeNull()
    expect(floodSummary([])).toBeNull()
  })

  it('names the worst stations first and counts the rest', () => {
    const level = (name: string, floodLevel: number) => ({ name, floodLevel, spa1: 100 })
    expect(floodSummary([level('A', 1), level('B', 3), level('C', 1), level('D', 2), calm])).toBe(
      'Povodňový stupeň platí na: B (3. stupeň), D (2. stupeň), A (1. stupeň) a dalších: 1.',
    )
  })
})
