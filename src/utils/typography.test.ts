import { expect, it } from 'vitest'
import { keepTogether } from './typography'

const shown = (text: string) => keepTogether(text).replaceAll('\u00a0', '_')

it('ends no line with a preposition of one letter, not even with two in a row', () => {
  expect(shown('Nejvyšší v okolí: Zlín.')).toBe('Nejvyšší v_okolí: Zlín.')
  expect(shown('V neděli i v pondělí')).toBe('V_neděli i_v_pondělí')
  expect(shown('Praha a Brno, bez vody')).toBe('Praha a_Brno, bez vody')
})

it('keeps a number with its unit and a day with its month', () => {
  expect(shown('z 29. 12. 15:41 na 320 cm (93 %, 97 km)')).toBe('z_29._12. 15:41 na 320_cm (93_%, 97_km)')
  expect(shown('Blízko 1. povodňového stupně: Nekoř 2. 1. večer')).toBe('Blízko 1._povodňového stupně: Nekoř 2._1._večer')
  expect(shown('chyba 1,05 °C na 2 stanicích')).toBe('chyba 1,05_°C na 2 stanicích')
})
