import { describe, expect, it } from 'vitest'
import { measuredNote } from './measuredNote'

const newestAt = '2026-12-24T22:30:00Z'

describe('note about the measurement behind the temperature', () => {
  it('names the time of the measurement, not of the page', () => {
    expect(measuredNote({ stations: 6, nearestKm: 1.02, newestAt })).toBe(
      'Teplotu upřesňuje 6 stanic z okolí, nejbližší 1 km, poslední měření 23:30.',
    )
  })

  it('uses the right Czech form for the number of stations', () => {
    expect(measuredNote({ stations: 1, nearestKm: 12.4, newestAt })).toBe(
      'Teplotu upřesňuje 1 stanice z okolí, vzdálená 12 km, poslední měření 23:30.',
    )
    expect(measuredNote({ stations: 3, nearestKm: 0.4, newestAt })).toContain('upřesňují 3 stanice z okolí, nejbližší do 1 km')
  })

  it('admits that nothing was measured nearby', () => {
    expect(measuredNote(null)).toBe('Teplota je jen z předpovědních modelů, čerstvé měření z okolí chybí.')
  })

  it('says nothing when it does not know', () => {
    expect(measuredNote(undefined)).toBeNull()
  })
})
