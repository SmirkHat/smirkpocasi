import { expect, it } from 'vitest'
import { sourceFailure } from './sourceFailure'

it.each([
  ['Aladin is unavailable.', 'Zdroj teď není dostupný.'],
  ['HTTP 503', 'Zdroj teď není dostupný.'],
  ['ČHMÚ map has no T', 'Zdroj teď není dostupný.'],
  ['Pirate Weather timeout.', 'Zdroj neodpověděl včas.'],
  ['The operation was aborted due to timeout', 'Zdroj neodpověděl včas.'],
  ['Minutely API request limit exceeded. Please try again in one minute.', 'Zdroj odmítl další dotazy, limit je vyčerpaný.'],
  ['WEATHERBIT_KEY is not configured.', 'Na serveru chybí přístupový klíč.'],
  ['HTTP 403', 'Zdroj odmítl přístup.'],
  ['Zdroj nemá pro tuto polohu pokrytí.', 'Zdroj nemá pro tuto polohu pokrytí.'],
  ['Nejsou dostupná čerstvá data pro stanice do 80 km.', 'Nejsou dostupná čerstvá data pro stanice do 80 km.'],
])('says in Czech why a source is missing: %s', (error, shown) => {
  expect(sourceFailure(error)).toBe(shown)
})
