import { describe, expect, it } from 'vitest'
import { againstNormal } from './againstNormal'
import type { ForecastDay } from './hourlyForecast'

/** Praha-Ruzyně, 1991-2020. */
const RUZYNE = [1.8, 3.7, 8.4, 14.5, 18.9, 22.2, 24.5, 24.4, 19.1, 12.9, 6.5, 2.7]

function sentence(key: string, tempMax: number | null, shown = tempMax, normals: number[] | null = RUZYNE) {
  return againstNormal({ key, tempMax } as ForecastDay, { tempMax: shown }, normals)
}

describe('againstNormal', () => {
  it('says how far the maximum is from what the season usually brings', () => {
    expect(sentence('2026-12-25', 7.2)).toBe('Nejvýš 7 °C, o 5 °C víc než obvykle koncem prosince.')
    expect(sentence('2026-07-15', 17.4)).toBe('Nejvýš 17 °C, o 7 °C méně než obvykle v polovině července.')
    expect(sentence('2027-01-05', -6.6)).toBe('Nejvýš −7 °C, o 9 °C méně než obvykle začátkem ledna.')
  })

  it('follows the season inside a month', () => {
    // The normal climbs from 11.5 °C at the start of April to 16.6 °C at its end.
    expect(sentence('2026-04-01', 15)).toBe('Nejvýš 15 °C, o 3 °C víc než obvykle začátkem dubna.')
    expect(sentence('2026-04-15', 15)).toBeNull()
    expect(sentence('2026-04-15', 13)).toBeNull()
    expect(sentence('2026-04-30', 13)).toBe('Nejvýš 13 °C, o 4 °C méně než obvykle koncem dubna.')
  })

  it('is silent when the day is ordinary, its maximum is over or nothing is known', () => {
    expect(sentence('2026-12-25', 4.4)).toBeNull()
    expect(sentence('2026-12-25', 7.2, 5)).toBeNull()
    expect(sentence('2026-12-25', null)).toBeNull()
    expect(sentence('2026-12-25', 7.2, 7.2, null)).toBeNull()
  })
})
