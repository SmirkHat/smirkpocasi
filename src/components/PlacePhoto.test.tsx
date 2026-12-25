import { describe, expect, it } from 'vitest'
import { photoCredit } from '../utils/photoCredit'

describe('photo credit', () => {
  it('strips Wikimedia boilerplate while keeping author and license', () => {
    expect(
      photoCredit({
        author: 'No machine-readable author provided. Thalion77~commonswiki assumed (based on copyright claims).',
        license: 'CC BY-SA 2.5',
      }),
    ).toBe('Thalion77, CC BY-SA 2.5')
  })

  it('falls back to the title when only boilerplate is present', () => {
    expect(
      photoCredit({
        author: 'No machine-readable author provided.',
        title: 'Liberec náměstí',
        license: 'CC BY-SA 4.0',
      }),
    ).toBe('Liberec náměstí, CC BY-SA 4.0')
  })

  it('keeps clean author names untouched', () => {
    expect(photoCredit({ author: 'Harold', license: 'CC BY-SA 3.0' })).toBe('Harold, CC BY-SA 3.0')
  })
})
