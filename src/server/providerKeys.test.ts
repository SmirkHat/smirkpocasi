import { afterEach, describe, expect, it, vi } from 'vitest'
import { PROVIDERS } from '../config/providers'
import { hasRequiredKey } from './fetchProvidersServer'

const provider = (id: string) => PROVIDERS.find((entry) => entry.id === id)!

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('hasRequiredKey', () => {
  it('drops a source whose key this deployment does not carry', () => {
    vi.stubEnv('WEATHERBIT_KEY', '')
    vi.stubEnv('WEATHER_BIT_KEY', '')
    vi.stubEnv('WUNDERGROUND_KEY', '')

    expect(hasRequiredKey(provider('weatherbit'))).toBe(false)
    expect(hasRequiredKey(provider('wunderground'))).toBe(false)
  })

  it('keeps it once one of its key names is set', () => {
    vi.stubEnv('WEATHERBIT_KEY', '')
    vi.stubEnv('WEATHER_BIT_KEY', 'test')
    vi.stubEnv('WUNDERGROUND_KEY', 'test')

    expect(hasRequiredKey(provider('weatherbit'))).toBe(true)
    expect(hasRequiredKey(provider('wunderground'))).toBe(true)
  })

  it('keeps every source that needs no key', () => {
    vi.stubEnv('WEATHERBIT_KEY', '')
    vi.stubEnv('WUNDERGROUND_KEY', '')

    expect(hasRequiredKey(provider('chmi'))).toBe(true)
    expect(hasRequiredKey(provider('sensorcommunity'))).toBe(true)
  })
})
