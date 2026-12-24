import { describe, expect, it } from 'vitest'
import { floodStateText, floodSummary } from './floodSummary'

const calm = { name: 'Praha - Nusle', floodLevel: 0, spa1: 120 }
const unknown = { name: 'Praha - Výtoň', floodLevel: null }

describe('floodStateText', () => {
  it('says what the height means', () => {
    expect(floodStateText({ ...calm, height: 57, dry: 43, spaPct: 48 })).toBe('normální stav')
    expect(floodStateText({ ...calm, height: 40, dry: 43, spaPct: 33 })).toBe('nízký stav')
    expect(floodStateText({ ...calm, height: 104, dry: 43, spaPct: 87 })).toBe('blízko 1. stupně')
    expect(floodStateText({ floodLevel: 2, spa1: 120, height: 170 })).toBe('2. stupeň, pohotovost')
  })

  it('never passes an unknown level off as a normal one', () => {
    expect(floodStateText({ floodLevel: null, height: 82 })).toBe('stupeň neznámý')
    expect(floodStateText({ floodLevel: 0, spa1: null, height: 82 })).toBe('stupeň neznámý')
  })

  it('accepts a gauge judged by flow, which has a level but no limit in centimetres', () => {
    expect(floodStateText({ floodLevel: 0, spa1: null, spaPct: 30, height: 82 })).toBe('normální stav')
  })
})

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
