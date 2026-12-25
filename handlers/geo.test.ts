import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (req: unknown, res: unknown) => Promise<unknown>
let handler: Handler

function call(headers: Record<string, string>) {
  const result: { status?: number; body?: any } = {}
  const res = {
    setHeader() {},
    status(code: number) {
      result.status = code
      return this
    },
    json(body: unknown) {
      result.body = body
      return this
    },
    end() {
      return this
    },
  }
  return Promise.resolve(handler({ method: 'GET', headers }, res)).then(() => result)
}

function mockGeoJs(payload: unknown, ok = true) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => payload })))
}

// The handler remembers the addresses it has looked up.
beforeEach(async () => {
  vi.resetModules()
  handler = (await import('./geo')).default
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('/api/geo', () => {
  it('prefers city coordinates from the edge without a third-party lookup', async () => {
    mockGeoJs({})
    const { body } = await call({
      'x-vercel-ip-latitude': '49.19',
      'x-vercel-ip-longitude': '16.60',
      'x-vercel-ip-city': 'Brno',
    })
    expect(body.name).toBe('Brno')
    expect(body.source).toBe('vercel')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('tries the IP lookup before settling for the capital of a country', async () => {
    mockGeoJs({ latitude: '49.39', longitude: '13.29', city: 'Klatovy', country: 'Czechia' })
    const { body } = await call({ 'cf-ipcountry': 'CZ', 'x-forwarded-for': '85.70.1.1' })
    expect(body.name).toBe('Klatovy')
    expect(body.source).toBe('geojs')
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/85.70.1.1.json'),
      expect.any(Object),
    )
  })

  it('skips private proxy hops and looks up the visitor IP', async () => {
    mockGeoJs({ latitude: '49.75', longitude: '13.38', city: 'Plzen', country: 'Czechia' })
    const { body } = await call({
      'x-forwarded-for': '85.70.1.1, 172.18.0.1',
      'x-real-ip': '172.18.0.1',
    })
    expect(body.name).toBe('Plzen')
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/85.70.1.1.json'),
      expect.any(Object),
    )
  })

  it('does not geolocate the API host when only a Docker hop is known', async () => {
    mockGeoJs({ latitude: '50.11', longitude: '8.68', city: 'Frankfurt', country: 'Germany' })
    const { status, body } = await call({
      'cf-ipcountry': 'CZ',
      'x-forwarded-for': '172.18.0.5',
    })
    expect(fetch).not.toHaveBeenCalled()
    expect(status).toBe(200)
    expect(body.name).toBe('Praha')
    expect(body.source).toBe('cloudflare-country')
  })

  it('falls back to the capital, under its own name, when the IP lookup fails', async () => {
    mockGeoJs({}, false)
    const { status, body } = await call({ 'cf-ipcountry': 'CZ', 'cf-ipcity': 'Brno' })
    expect(status).toBe(200)
    expect(body.name).toBe('Praha')
    expect(body.lat).toBeCloseTo(50.0755)
    expect(body.source).toBe('cloudflare-country')
  })

  it('reports failure when nothing is known', async () => {
    mockGeoJs({}, false)
    const { status } = await call({})
    expect(status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('names the capital when the looked-up address is in another country than the visitor', async () => {
    mockGeoJs({ latitude: '50.1169', longitude: '8.6837', city: 'Frankfurt am Main', country: 'Germany', country_code: 'DE' })
    const { body } = await call({ 'cf-ipcountry': 'CZ', 'x-forwarded-for': '85.70.1.1' })
    expect(body).toMatchObject({ name: 'Praha', country: 'CZ', accuracy: 'country', source: 'cloudflare-country' })
  })

  it.each(['XX', 'T1'])('does not hold %s, an unknown country, against the lookup', async (country) => {
    mockGeoJs({ latitude: '49.39', longitude: '13.29', city: 'Klatovy', country: 'Czechia', country_code: 'CZ' })
    const { body } = await call({ 'cf-ipcountry': country, 'x-forwarded-for': '85.70.1.1' })
    expect(body).toMatchObject({ name: 'Klatovy', accuracy: 'ip' })
  })

  it('looks up the visitor, not the edge, when the proxy behind Cloudflare rewrites the chain', async () => {
    mockGeoJs({ latitude: '49.39', longitude: '13.29', city: 'Klatovy', country: 'Czechia', country_code: 'CZ' })
    const { body } = await call({
      'x-forwarded-for': '162.158.86.1',
      'x-real-ip': '162.158.86.1',
      'cf-connecting-ip': '85.70.1.1',
      'cf-ipcountry': 'CZ',
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/85.70.1.1.json'), expect.any(Object))
    expect(body.name).toBe('Klatovy')
  })

  it('looks the same visitor up once, but asks again after a failure', async () => {
    const visitor = { 'x-forwarded-for': '85.70.1.1' }
    mockGeoJs({}, false)
    expect((await call(visitor)).status).toBe(404)
    mockGeoJs({ latitude: '49.39', longitude: '13.29', city: 'Klatovy', country: 'Czechia', country_code: 'CZ' })
    const answers = [await call(visitor), await call(visitor), await call({ ...visitor, 'cf-ipcountry': 'SK' })]
    expect(fetch).toHaveBeenCalledTimes(1)
    // What the edge says about the visitor still decides.
    expect(answers.map(({ body }) => body.name)).toEqual(['Klatovy', 'Klatovy', 'Bratislava'])
  })

  it('never looks up an edge address, even when nothing else is known', async () => {
    mockGeoJs({ latitude: '37.751', longitude: '-97.822', country: 'United States', country_code: 'US' })
    const { status } = await call({ 'x-forwarded-for': '172.71.250.1' })
    expect(status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('ignores Vercel coordinates that describe a Cloudflare edge in front of it', async () => {
    mockGeoJs({ latitude: '49.39', longitude: '13.29', city: 'Klatovy', country: 'Czechia', country_code: 'CZ' })
    const { body } = await call({
      'x-vercel-ip-latitude': '50.11',
      'x-vercel-ip-longitude': '8.68',
      'x-vercel-ip-city': 'Frankfurt',
      'x-vercel-ip-country': 'DE',
      'x-forwarded-for': '162.158.86.1',
      'cf-connecting-ip': '85.70.1.1',
      'cf-ipcountry': 'CZ',
    })
    expect(body.name).toBe('Klatovy')
  })
})
