import { describe, expect, it } from 'vitest'
import { hasEssentialSources } from './fetchProvidersServer'

const providers = [
  { id: 'chmi', weight: 0 },
  { id: 'netatmo', weight: 0 },
  { id: 'arome', weight: 6 },
  { id: 'ecmwf_ifs', weight: 32 },
  { id: 'tomorrowio', weight: 2 },
]
const NATIONAL = new Set(['chmi'])
const without = (...late: string[]) => (index: number) => !late.includes(providers[index].id)

describe('hasEssentialSources', () => {
  it('lets a light source be late', () => {
    expect(hasEssentialSources(providers, without('tomorrowio'), NATIONAL)).toBe(true)
  })

  it('waits for the station networks it is told to', () => {
    expect(hasEssentialSources(providers, without('chmi'), NATIONAL)).toBe(false)
    expect(hasEssentialSources(providers, without('netatmo'), NATIONAL)).toBe(true)
    expect(hasEssentialSources(providers, without('netatmo'), new Set(['chmi', 'netatmo']))).toBe(false)
  })

  it('waits while more than a twentieth of the model weight is late', () => {
    expect(hasEssentialSources(providers, without('arome'), NATIONAL)).toBe(false)
  })
})
