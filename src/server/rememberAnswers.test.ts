import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adaptVercelHandler, type LegacyHandler } from './adaptVercelHandler'
import { rememberAnswers } from './rememberAnswers'

let now = 1_800_000_000_000

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})

afterEach(() => {
  vi.restoreAllMocks()
})

function counting(status = 200, cacheControl = 'public, s-maxage=300, stale-while-revalidate=600') {
  const run = vi.fn<LegacyHandler>(async (_req, res) => {
    res.setHeader('Cache-Control', cacheControl)
    res.status(status).json({ run: run.mock.calls.length })
  })
  const ask = async (path: string, headers = {}) => {
    const response = await handler({ request: new Request(`https://api.test/api/hydro?${path}`, { headers }) })
    return { response, body: await response.json() }
  }
  const handler = rememberAnswers(adaptVercelHandler(run))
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

  it('keeps places and asking sites apart', async () => {
    const { run, ask } = counting()
    await ask('lat=50')
    await ask('lat=51')
    await ask('lat=50', { Origin: 'https://ui.test' })
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('stops sharing a run that hangs', async () => {
    const run = vi.fn<LegacyHandler>(() => new Promise(() => undefined))
    const handler = rememberAnswers(adaptVercelHandler(run))
    const request = () => ({ request: new Request('https://api.test/api/hydro') })
    void handler(request())
    void handler(request())
    expect(run).toHaveBeenCalledTimes(1)
    now += 10_000
    void handler(request())
    expect(run).toHaveBeenCalledTimes(2)
  })
})
