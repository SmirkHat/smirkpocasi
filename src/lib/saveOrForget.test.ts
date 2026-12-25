import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveOrForget } from './saveOrForget'

afterEach(() => vi.unstubAllGlobals())

describe('saving to the browser', () => {
  it('drops the old entry when the new one does not fit', () => {
    const kept = new Map([['rivers', '"old"']])
    vi.stubGlobal('localStorage', {
      setItem() {
        throw new DOMException('full', 'QuotaExceededError')
      },
      removeItem: (key: string) => kept.delete(key),
    })
    saveOrForget('rivers', 'new')
    expect(kept.size).toBe(0)
  })

  it('goes on without a word when site data is blocked', () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError')
      },
    })
    try {
      expect(() => saveOrForget('rivers', 'new')).not.toThrow()
    } finally {
      if (before) Object.defineProperty(globalThis, 'localStorage', before)
      else Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })
})
