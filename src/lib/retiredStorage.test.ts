import { afterEach, expect, it, vi } from 'vitest'
import { removeRetiredStorage } from './retiredStorage'

afterEach(() => vi.unstubAllGlobals())

const sources: Record<string, string> = import.meta.glob(['../**/*.{ts,tsx}', '!./retiredStorage*'], { query: '?raw', import: 'default', eager: true })

it('removes no key that the app still uses', () => {
  const used = Object.values(sources).flatMap((code) => code.match(/smirkpocasi:[^'"`$\s]+/g) ?? [])
  expect(used).toContain('smirkpocasi:favorites')

  const removed: string[] = []
  vi.stubGlobal('localStorage', { removeItem: (key: string) => removed.push(key) })
  removeRetiredStorage()
  expect(removed).toContain('smirkpocasi:last-weather')
  expect(removed.filter((key) => used.includes(key))).toEqual([])
})

it('survives blocked storage', () => {
  const removeItem = () => {
    throw new DOMException('denied', 'SecurityError')
  }
  vi.stubGlobal('localStorage', { removeItem })
  expect(removeRetiredStorage).not.toThrow()
})
