import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runLegacyJson } from '../src/server/runLegacyHandler'

const MINUTE = 60_000
const START = Date.parse('2026-12-24T12:00:00Z')
let now = START

beforeEach(() => {
  vi.resetModules()
  now = START
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function stubAccuweather(overrides: { location?: () => Response; hourly120?: () => Response } = {}) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const step = url.includes('/locations/') ? 'location' : url.includes('/120hour/') ? 'hourly120' : url.includes('/24hour/') ? 'hourly24' : 'current'
    asked.push(step)
    if (step === 'location') return overrides.location?.() ?? Response.json({ Key: '125566' })
    if (step === 'hourly120') return overrides.hourly120?.() ?? Response.json(Array.from({ length: 120 }, () => ({})))
    if (step === 'hourly24') return Response.json(Array.from({ length: 24 }, () => ({})))
    return Response.json([{ Temperature: { Metric: { Value: 5 } } }])
  })
  return asked
}

async function ask(): Promise<any> {
  return runLegacyJson((await import('./accuweather')).default as any, { lat: '50.075', lon: '14.438' })
}

describe('/api/accuweather', () => {
  it('needs one call on the second visit', async () => {
    const asked = stubAccuweather()
    await ask()
    asked.length = 0
    now += 10 * MINUTE
    await ask()
    expect(asked).toEqual(['current'])
  })

  it.each([
    ['an HTML page', () => new Response('<html></html>')],
    ['an answer without a key', () => Response.json({ Message: 'later' })],
  ])('comes back a minute after %s instead of the place key', async (_name, bad) => {
    const answers = [bad, () => Response.json({ Key: '125566' })]
    stubAccuweather({ location: () => (answers.length > 1 ? answers.shift()! : answers[0])() })
    await expect(ask()).rejects.toThrow()
    now += MINUTE
    expect((await ask()).locationKey).toBe('125566')
  })

  it('asks a paid key for five days again after one refusal', async () => {
    vi.stubEnv('ACCUWEATHER_KEY', 'paid')
    const answers = [() => Response.json({}, { status: 403 }), () => Response.json(Array.from({ length: 120 }, () => ({})))]
    stubAccuweather({ hourly120: () => (answers.length > 1 ? answers.shift()! : answers[0])() })
    expect((await ask()).hourlyHours).toBe(24)
    now += 21 * MINUTE
    expect((await ask()).hourlyHours).toBe(120)
  })

  it('remembers the refusal of the site key, but not for ever', async () => {
    const asked = stubAccuweather({ hourly120: () => Response.json({}, { status: 403 }) })
    await ask()
    now += 21 * MINUTE
    await ask()
    expect(asked.filter((step) => step === 'hourly120')).toHaveLength(1)
    now += 24 * 60 * MINUTE
    await ask()
    expect(asked.filter((step) => step === 'hourly120')).toHaveLength(2)
  })
})
