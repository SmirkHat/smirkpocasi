import { afterEach, describe, expect, it, vi } from 'vitest'
import handler from './geocode'

function call(query: Record<string, string>) {
  const result: { status?: number; body?: any; cacheControl?: string } = {}
  const res = {
    setHeader(name: string, value: string) {
      if (name === 'Cache-Control') result.cacheControl = value
    },
    status(code: number) {
      result.status = code
      return this
    },
    json(body: unknown) {
      result.body = body
      return this
    },
  }
  return Promise.resolve(handler({ query }, res)).then(() => result)
}

function mockUpstreams(nominatim: unknown, photon: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const payload = String(url).includes('nominatim') ? nominatim : photon
      return payload ? { ok: true, json: async () => payload } : { ok: false, status: 503 }
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('/api/geocode reverse lookup', () => {
  it('names the coordinates, with the district as detail', async () => {
    mockUpstreams(
      { address: { city: 'Brno', suburb: 'Veveří', county: 'okres Brno-město' } },
      null,
    )
    const { status, body } = await call({ lat: '49.2001', lon: '16.6001' })
    expect(status).toBe(200)
    expect(body).toMatchObject({ name: 'Brno', label: 'Veveří · okres Brno-město', source: 'nominatim' })
  })

  it('falls back to Photon when Nominatim is unavailable', async () => {
    mockUpstreams(null, { features: [{ properties: { city: 'Klatovy', county: 'Plzeňský kraj' } }] })
    const { body } = await call({ lat: '49.3902', lon: '13.2902' })
    expect(body).toMatchObject({ name: 'Klatovy', source: 'photon' })
  })

  it('asks upstream only once for the same spot', async () => {
    mockUpstreams({ address: { town: 'Luby' } }, null)
    await call({ lat: '50.2503', lon: '12.4003' })
    await call({ lat: '50.2503', lon: '12.4003' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports when nobody knows the place, and rejects bad input', async () => {
    mockUpstreams(null, null)
    expect((await call({ lat: '10.1004', lon: '10.1004' })).status).toBe(404)
    expect((await call({ lat: 'abc', lon: '10' })).status).toBe(400)
  })
})

describe('/api/geocode search', () => {
  const place = { name: 'Hodonín', latitude: 48.85, longitude: 17.13, country_code: 'CZ', feature_code: 'PPL', population: 24000 }

  function mockSearch({ openMeteoUp }: { openMeteoUp: boolean }) {
    vi.stubGlobal('fetch', async (url: string) => {
      if (String(url).includes('open-meteo') && !openMeteoUp) return { ok: false, status: 503, json: async () => ({}) }
      const payload = String(url).includes('open-meteo') ? { results: [place] } : String(url).includes('photon') ? { features: [] } : []
      return { ok: true, status: 200, json: async () => payload }
    })
  }

  it('lets caches keep a complete answer', async () => {
    mockSearch({ openMeteoUp: true })
    const { body, cacheControl } = await call({ q: 'Hodonín' })
    expect(body[0].name).toBe('Hodonín')
    expect(cacheControl).toContain('max-age=86400')
  })

  it.each([
    ['the web page of Open-Meteo', 'open-meteo', 'no-store'],
    ['the web page of Photon', 'photon', 'no-store'],
    ['the web page of Nominatim', 'nominatim', 'no-store'],
    ['three empty answers', 'none of them', 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800'],
  ])('does not keep "no such place" because of a web page with status 200: %s', async (_name, broken, expected) => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes(broken)) return new Response('<!doctype html><title>Údržba</title>')
      return Response.json(url.includes('open-meteo') ? { generationtime_ms: 0.4 } : url.includes('photon') ? { features: [] } : [])
    })
    const { status, body, cacheControl } = await call({ q: 'Nikde nad Ničím' })
    expect({ status, body, cacheControl }).toEqual({ status: 200, body: [], cacheControl: expected })
  })

  it('does not let "no such place" stick for a day when a source was down', async () => {
    mockSearch({ openMeteoUp: false })
    const { status, body, cacheControl } = await call({ q: 'Hodonín' })
    expect({ status, body }).toEqual({ status: 200, body: [] })
    expect(cacheControl).toBe('no-store')
  })
})
