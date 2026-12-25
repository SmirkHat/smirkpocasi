import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { benchmarkQuestion } from '../../handlers/benchmark'
import { apiHandlers, type LegacyHandler } from './adaptVercelHandler'

let now = 1_800_000_000_000

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const remembered = (run: LegacyHandler) => apiHandlers(run, { rememberBy: ({ lat, lon }) => ({ lat, lon }) }).GET

function counting(status = 200, cacheControl = 'public, s-maxage=300, stale-while-revalidate=600') {
  const run = vi.fn<LegacyHandler>(async (_req, res) => {
    res.setHeader('Cache-Control', cacheControl)
    res.status(status).json({ run: run.mock.calls.length })
  })
  const ask = async (path: string, headers = {}) => {
    const response = await handler({ request: new Request(`https://api.test/api/hydro?${path}`, { headers }) })
    return { response, body: await response.json() }
  }
  const handler = remembered(run)
  return { run, ask }
}

describe('rememberAnswers', () => {
  it('answers repeats and simultaneous requests from one run, whatever the parameter order', async () => {
    const { run, ask } = counting()
    await Promise.all([ask('lat=50&lon=14'), ask('lon=14&lat=50')])
    now += 299_000
    expect((await ask('lat=50&lon=14')).body).toEqual({ run: 1 })
    now += 1000
    expect((await ask('lat=50&lon=14')).body).toEqual({ run: 2 })
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('tells a CDN only what is left of the lifetime', async () => {
    const { ask } = counting()
    await ask('lat=50')
    now += 100_000
    const { response } = await ask('lat=50')
    expect(response.headers.get('CDN-Cache-Control')).toBe('public, s-maxage=200, stale-while-revalidate=600')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
  })

  it.each([
    ['an error', 502, 'public, s-maxage=300'],
    ['an answer that must not be stored', 200, 'no-store'],
  ])('never keeps %s', async (_name, status, cacheControl) => {
    const { run, ask } = counting(status, cacheControl)
    await ask('lat=50')
    await ask('lat=50')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('keeps places and allowed sites apart', async () => {
    vi.stubEnv('CORS_ORIGINS', 'https://ui.test')
    const { run, ask } = counting()
    await ask('lat=50')
    await ask('lat=51')
    const { response } = await ask('lat=50', { Origin: 'https://ui.test' })
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://ui.test')
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('runs once for the same question, whatever a stranger adds to it', async () => {
    const { run, ask } = counting()
    for (let request = 0; request < 100; request += 1) {
      await ask(`lat=50&_=${request}`, { Origin: `https://site${request}.test` })
    }
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('does not stretch a lifetime when the clock is set back', async () => {
    const { run, ask } = counting()
    await ask('lat=50')
    now -= 3600_000
    const { response } = await ask('lat=50')
    expect(run).toHaveBeenCalledTimes(2)
    expect(response.headers.get('CDN-Cache-Control')).toContain('s-maxage=300,')
  })

  it('stops sharing a run that hangs', async () => {
    const run = vi.fn<LegacyHandler>(() => new Promise(() => undefined))
    const handler = remembered(run)
    const request = () => ({ request: new Request('https://api.test/api/hydro') })
    void handler(request())
    void handler(request())
    expect(run).toHaveBeenCalledTimes(1)
    now += 10_000
    void handler(request())
    expect(run).toHaveBeenCalledTimes(2)
  })
})

describe('benchmarkQuestion', () => {
  const key = (query: Record<string, string>) => JSON.stringify(benchmarkQuestion(query))

  it('reads values it does not know as the question they are answered with', () => {
    const plain = key({ field: 'temperature' })
    for (const query of [{}, { station: 'nowhere' }, { field: 'snow' }, { month: '1850-01' }, { month: '2999-12' }, { valid: '7' }]) {
      expect(key(query)).toBe(plain)
    }
  })

  it('tells real questions apart', () => {
    const month = new Date(now).toISOString().slice(0, 7)
    const queries = [{}, { field: 'rain' }, { dataset: 'archive' }, { station: '11518' }, { month }, { view: 'target', valid: '3600' }]
    expect(new Set(queries.map(key)).size).toBe(queries.length)
  })
})
