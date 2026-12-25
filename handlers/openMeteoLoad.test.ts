import { afterEach, expect, it, vi } from 'vitest'
import { onFakeClock } from '../src/server/fakeClock.testing'
import { runLegacyJson } from '../src/server/runLegacyHandler'
import { MIDNIGHT, upstreams } from '../src/server/upstreams.testing'
import './home'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('asks Open-Meteo four things at a time when ten new places come at once, the weather of each place first', async () => {
  const now = MIDNIGHT + 10 * 3600_000
  vi.useFakeTimers({ now })
  const answer = upstreams({ now })
  let running = 0
  let peak = 0
  vi.stubGlobal('fetch', async (input: string | URL) => {
    if (!/^https:\/\/(ensemble-)?api\.open-meteo\.com/.test(String(input))) return answer(input)
    running += 1
    peak = Math.max(peak, running)
    await new Promise((resolve) => setTimeout(resolve, 150))
    running -= 1
    return answer(input)
  })
  vi.resetModules()
  const { default: handler } = await import('./home')
  const places = Array.from({ length: 10 }, (_, index) => ({ lat: String(49 + index / 10), lon: '15', view: 'compact' }))
  const { value } = await onFakeClock(Promise.all(places.map((place) => runLegacyJson(handler as any, place)))) as any
  expect(peak).toBe(4)
  expect(value.map((body: any) => body.weather?.timezone)).toEqual(places.map(() => 'Europe/Prague'))
})
