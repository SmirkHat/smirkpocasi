import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { RiverStation } from './riverStations'
import { LEVEL_MARKS, floodStateClass, floodStateText, gaugeFill, matchesQuery, rankStations, waterNotice } from './riverStations'

const place = { lat: 50, lon: 14 }
const calm = { floodLevel: 0, spa1: 120, spa2: 160, spa3: 220 }

function station(id: string, distance: number, extra: Partial<RiverStation> = {}): RiverStation {
  return { id, name: id, distance, ...calm, spaPct: 40, ...extra }
}

describe('rankStations', () => {
  it('puts flooded stations first and those close to a flood second, whatever their distance', () => {
    const ranked = rankStations(
      [station('near', 1), station('far close', 90, { spaPct: 93 }), station('close', 12, { spaPct: 91 })],
      [station('far flood', 120, { floodLevel: 1, spaPct: 110 }), station('flood', 30, { floodLevel: 3, spaPct: 210 })],
      place,
    )
    expect(ranked.map(({ id }) => id)).toEqual(['flood', 'far flood', 'close', 'far close', 'near'])
  })

  it('lists a gauge known from both answers once, with its details and distance', () => {
    const ranked = rankStations(
      [{ id: 7, name: 'Nusle', dry: 43, distance: 1 }],
      [{ id: '7', name: 'Nusle', lat: 50, lon: 14.02, ...calm }, { id: 'x', lat: 50, lon: 14.14, ...calm }],
      place,
    )
    expect(ranked).toHaveLength(2)
    expect(ranked[0]).toMatchObject({ dry: 43, distance: 1, spa1: 120 })
    expect(ranked[1].distance).toBe(10)
  })

  it('does not take a share of something else for closeness to a flood', () => {
    const german = station('Dresden', 100, { floodLevel: null, spa1: null, spaPct: 97, fillReference: 'MHW' })
    expect(rankStations([german, station('near', 1)], [], place)[0].id).toBe('near')
    expect(floodStateText(german)).toBe('stupeň neznámý')
  })
})

describe('floodStateText', () => {
  it('says what the height means', () => {
    expect(floodStateText({ id: 1, ...calm, height: 57, dry: 43, spaPct: 48 })).toBe('normální stav')
    expect(floodStateText({ id: 1, ...calm, height: 40, dry: 43, spaPct: 33 })).toBe('nízký stav')
    expect(floodStateText({ id: 1, ...calm, height: 111, dry: 43, spaPct: 92.5 })).toBe('blízko 1. stupně')
    expect(floodStateText({ id: 1, ...calm, floodLevel: 2, height: 170 })).toBe('2. stupeň, pohotovost')
  })

  it('never passes an unknown level off as a normal one', () => {
    expect(floodStateText({ id: 1, floodLevel: null, height: 82 })).toBe('stupeň neznámý')
    expect(floodStateText({ id: 1, floodLevel: 0, spa1: null, height: 82 })).toBe('stupeň neznámý')
  })

  it('accepts a gauge judged by flow, which has a level but no limit in centimetres', () => {
    expect(floodStateText({ id: 1, floodLevel: 0, spa1: null, spaPct: 9, height: 47, dry: 45 })).toBe('normální stav')
  })
})

describe('waterNotice', () => {
  // Numbers stay with their units at the end of a line.
  const text = (stations: RiverStation[]) => waterNotice(stations)?.text.replaceAll('\u00a0', ' ')

  it('stays calm and counts only stations that can tell', () => {
    expect(waterNotice([station('A', 1), station('B', 2, { floodLevel: null, spaPct: null })])).toEqual({
      state: 'calm',
      text: 'Povodňový stupeň teď v okolí neplatí (hodnocené stanice: 1).',
    })
    expect(waterNotice([{ id: 1, floodLevel: null }])).toBeNull()
    expect(waterNotice([])).toBeNull()
  })

  it('names what is close to a flood', () => {
    const stations = [station('Kolín', 52, { spaPct: 93.4 }), station('A', 1)]
    expect(waterNotice(stations)?.state).toBe('close')
    expect(text(stations)).toBe('Blízko 1. povodňového stupně: Kolín (93 %, 52 km).')
  })

  it('names the nearest floods and never hides a higher one further away', () => {
    const flood = (name: string, distance: number, floodLevel: number) => station(name, distance, { floodLevel })
    expect(text([flood('A', 1, 2), flood('B', 5, 1)])).toBe('Povodňový stupeň: A (2. stupeň, 1 km), B (1. stupeň, 5 km).')
    expect(text([flood('A', 1, 1), flood('B', 5, 1), flood('C', 9, 2), flood('D', 20, 1), flood('E', 80, 3)])).toBe(
      'Povodňový stupeň: A (1. stupeň, 1 km), B (1. stupeň, 5 km), C (2. stupeň, 9 km). Nejvyšší v okolí: E (3. stupeň, 80 km). Dalších stanic: 1.',
    )
  })
})

describe('gaugeFill', () => {
  it('puts the levels at the same places for every river', () => {
    const at = (height: number) => gaugeFill({ id: 1, ...calm, height, floodLevel: 1, spaPct: (height / 120) * 100 })
    expect(at(60)).toBeCloseTo(LEVEL_MARKS[0] / 2)
    expect(at(120)).toBeCloseTo(LEVEL_MARKS[0])
    expect(at(160)).toBeCloseTo(LEVEL_MARKS[1])
    expect(at(190)).toBeCloseTo((LEVEL_MARKS[1] + LEVEL_MARKS[2]) / 2)
    expect(at(400)).toBe(1)
  })

  it('shows only the level itself when the limits in centimetres are missing', () => {
    const fill = gaugeFill({ id: 1, floodLevel: 2, spaPct: 150, height: 300 })!
    expect(fill).toBeGreaterThan(LEVEL_MARKS[1])
    expect(fill).toBeLessThan(LEVEL_MARKS[2])
    expect(gaugeFill({ id: 1, floodLevel: null, height: 82 })).toBeNull()
  })
})

describe('matchesQuery', () => {
  it('ignores case and diacritics', () => {
    expect(matchesQuery({ id: 1, name: 'Týniště nad Orlicí', river: 'Orlice' }, 'tyniste')).toBe(true)
    expect(matchesQuery({ id: 1, name: 'Nusle', river: 'Botič' }, 'BOTIČ')).toBe(true)
    expect(matchesQuery({ id: 1, name: 'Nusle', river: 'Botič' }, 'vltava')).toBe(false)
    expect(matchesQuery({ id: 1 }, '  ')).toBe(true)
  })
})

describe('the colour of the flood state', () => {
  const styles = readFileSync('src/styles.css', 'utf8')
  const token = (name: string) => styles.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))![1]
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const onCard = (name: string) => (luminance(token(name)) + 0.05) / (luminance(token('card')) + 0.05)

  it('sets danger apart from the two levels before it', () => {
    const classes = [0, 1, 2, 3].map((floodLevel) => floodStateClass({ floodLevel, spa1: 100, spaPct: 50 } as RiverStation))
    expect(classes).toEqual(['text-muted-foreground', 'font-medium text-warning-foreground', 'font-medium text-warning-foreground', 'font-medium text-destructive-foreground'])
  })

  it('stays readable on the card (WCAG AA for small text)', () => {
    for (const name of ['destructive-foreground', 'warning-foreground', 'muted-foreground']) expect(onCard(name)).toBeGreaterThan(4.5)
    // The red of the bar would not be enough for the words.
    expect(onCard('destructive')).toBeLessThan(4.5)
  })
})
