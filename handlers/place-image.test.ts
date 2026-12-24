import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler from './place-image'

const HOUR = 60 * 60 * 1000
let now = 1_800_000_000_000

async function ask() {
  const headers: Record<string, string> = {}
  let body: any
  const res = {
    setHeader(name: string, value: string) {
      headers[name] = value
    },
    status() {
      return this
    },
    json(payload: unknown) {
      body = payload
    },
  }
  await handler({ query: { lat: '49.39', lon: '13.29', name: 'Klatovy' } }, res)
  return { body, headers }
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('/api/place-image', () => {
  it('looks again after an hour when Wikimedia was down, instead of keeping the web search hit for a week', async () => {
    const upstream = vi.fn(async () => new Response('{}', { status: 503 }))
    vi.stubGlobal('fetch', upstream)

    const first = await ask()
    expect(first.body.source).toBe('Bing (web)')
    expect(first.headers['Cache-Control']).toBe('public, max-age=3600, s-maxage=3600')

    const asked = upstream.mock.calls.length
    now += HOUR - 1
    expect((await ask()).headers['X-Place-Image-Cache']).toBe('HIT')
    expect(upstream).toHaveBeenCalledTimes(asked)
    now += 1
    expect((await ask()).headers['X-Place-Image-Cache']).toBe('MISS')
    expect(upstream.mock.calls.length).toBeGreaterThan(asked)
  })
})
