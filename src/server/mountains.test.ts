import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const PEC = { lat: 50.694, lon: 15.733, elevation: 769 }

describe('the mountains on a bad day', () => {
  const START = Date.parse('2026-12-24T10:58:00Z')
  let asked: string[] = []
  let answer: (path: string) => Response

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers({ now: START })
    asked = []
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url.replace(/^.*(klima|bulletins)\//, ''))
      return answer(url)
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('keeps the page silent and unharmed when everything fails or hangs', async () => {
    for (const broken of [() => new Response('<html>', { status: 200 }), () => new Response(null, { status: 503 }), () => new Promise(() => undefined) as never]) {
      vi.resetModules()
      answer = broken
      const { mountainFiles, mountainReport } = await import('./mountains')
      const pending = mountainFiles(START)
      await vi.advanceTimersByTimeAsync(300)
      expect(mountainReport(await pending, PEC, { temperature: 1, weatherCode: 3, sunrise: 480, sunset: 965 })).toBeNull()
    }
  })

  it('asks nobody in summer', async () => {
    const { keepMountainsFresh, mountainFiles } = await import('./mountains')
    const july = Date.parse('2026-07-10T10:00:00Z')
    keepMountainsFresh(july)
    expect(await mountainFiles(july)).toBeNull()
    expect(asked).toEqual([])
  })
})
