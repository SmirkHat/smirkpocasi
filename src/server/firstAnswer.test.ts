import { afterEach, describe, expect, it, vi } from 'vitest'
import { onFakeClock } from './fakeClock.testing'
import { MIDNIGHT, chmiOpenData, upstreams } from './upstreams.testing'
// Loads the whole server before the first test starts, so that a busy machine does not use up the time limit of that test.
import './fetchProvidersServer'

const MINUTE = 60_000
const NOW = MIDNIGHT + (10 * 60 + 52) * MINUTE

const after = (ms: number, answer: () => Response) => () => new Promise<Response>((resolve) => setTimeout(() => resolve(answer()), ms))
const never = () => new Promise<Response>(() => undefined)

/** The first answer for Praha and how long the visitor waited for it. */
async function firstAnswer({ chmi, slowModels = false, hasQuota = true }: { chmi: () => Promise<Response>; slowModels?: boolean; hasQuota?: boolean }) {
  vi.useFakeTimers({ now: NOW })
  const answer = upstreams({ now: NOW, chmiOpenData: chmi, chmiMap: chmi })
  let model = 0
  vi.stubGlobal('fetch', (input: string | URL) => {
    const isModel = String(input).includes('api.open-meteo.com')
    if (!hasQuota && String(input).includes('open-meteo.com')) return Promise.resolve(Response.json({ error: true }, { status: 429 }))
    return slowModels && isModel && (model += 1) % 3 === 0 ? never() : answer(input)
  })
  vi.resetModules()
  const { buildServerConsensus } = await import('./fetchProvidersServer')
  const { value: result, tookMs: waitedMs } = await onFakeClock(buildServerConsensus({ lat: 50.075, lon: 14.438 }))
  return { result, waitedMs }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// A late ČHMÚ moves the temperature on the page by more than 1 °C in one case out of ten.
describe('the first answer', () => {
  const measured = () => chmiOpenData(NOW, 32, 3)

  it.each([false, true])('waits for a slow ČHMÚ, also while models hang: %s', async (slowModels) => {
    const { result, waitedMs } = await firstAnswer({ chmi: after(2800, measured), slowModels })
    expect(result.temperatureMeasurement).toMatchObject({ stations: 1 })
    expect(result.sources.map((source) => source.id)).toContain('chmi')
    expect(waitedMs).toBeLessThan(3000)
  })

  it('does not wait longer than ČHMÚ may take at most', async () => {
    const { result, waitedMs } = await firstAnswer({ chmi: never })
    expect(result.temperatureMeasurement).toBeNull()
    // Still on its way, so the answer must not pass for a complete one.
    expect(result).toMatchObject({ partial: true, stationsMissing: true })
    expect(waitedMs).toBeGreaterThanOrEqual(3000)
    expect(waitedMs).toBeLessThan(3300)
  })

  it('goes out after five seconds with the few forecasts that came when Open-Meteo refuses and ČHMÚ hangs', async () => {
    const { result, waitedMs } = await firstAnswer({ chmi: never, hasQuota: false })
    expect(result.sources.filter((source) => source.status === 'ok').map((source) => source.id)).toEqual(['aladin', 'yr'])
    expect(result.consensus.temperature).toBeCloseTo(5, 1)
    expect(result).toMatchObject({ partial: true, stationsMissing: true })
    expect(waitedMs).toBeLessThanOrEqual(5050)
  })

  it('holds nobody up when ČHMÚ is quick', async () => {
    const { result, waitedMs } = await firstAnswer({ chmi: async () => measured() })
    expect(result.temperatureMeasurement).toMatchObject({ stations: 1 })
    expect(waitedMs).toBeLessThan(500)
  })
})
