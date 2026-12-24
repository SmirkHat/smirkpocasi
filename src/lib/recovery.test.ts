import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RECOVERY_PAUSE_MS, claimAutomaticRecovery } from './recovery'

const NOW = 1_800_000_000_000

describe('claimAutomaticRecovery', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('allows one reload and then none for ten minutes, however often the page starts again', () => {
    expect(claimAutomaticRecovery(NOW)).toBe(true)
    for (let second = 1; second < RECOVERY_PAUSE_MS / 1000; second += 37) {
      expect(claimAutomaticRecovery(NOW + second * 1000)).toBe(false)
    }
    expect(claimAutomaticRecovery(NOW + RECOVERY_PAUSE_MS)).toBe(true)
  })

  it('is not blocked for hours by a clock that was set back', () => {
    claimAutomaticRecovery(NOW)
    expect(claimAutomaticRecovery(NOW - 5 * 60 * 60 * 1000)).toBe(true)
  })

  it('never reloads by itself when it could not remember it', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(claimAutomaticRecovery(NOW)).toBe(false)
  })
})
