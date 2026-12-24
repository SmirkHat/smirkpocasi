import { describe, expect, it } from 'vitest'
import { hasEssentialSources } from './fetchProvidersServer'

const providers = [
  { id: 'chmi', weight: 0 },
  { id: 'netatmo', weight: 0 },
  { id: 'arome', weight: 6 },
  { id: 'ecmwf_ifs', weight: 32 },
  { id: 'tomorrowio', weight: 2 },
]
const without = (...late: string[]) => (index: number) => !late.includes(providers[index].id)

describe('hasEssentialSources', () => {
  it('lets a personal station network and a light source be late', () => {
    expect(hasEssentialSources(providers, without('netatmo', 'tomorrowio'))).toBe(true)
  })

  it('waits for the national station network', () => {
    expect(hasEssentialSources(providers, without('chmi'))).toBe(false)
  })

  it('waits while more than a twentieth of the model weight is late', () => {
    expect(hasEssentialSources(providers, without('arome'))).toBe(false)
  })
})
