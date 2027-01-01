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

  type Entry = [name: string, country: string, code: string, population: number, lat: number, lon: number]
  const toOpenMeteo = ([name, country_code, feature_code, population, latitude, longitude]: Entry) => ({ name, country_code, feature_code, population, latitude, longitude })

  /** As recorded on 25 December 2026, cut to the entries that matter. */
  function mockPlaces(world: Entry[], czech: Entry[] | null) {
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.includes('open-meteo')) return Response.json(url.includes('photon') ? { features: [] } : [])
      if (!url.includes('countryCode=CZ')) return Response.json({ results: world.map(toOpenMeteo) })
      return czech ? Response.json({ results: czech.map(toOpenMeteo) }) : new Response('', { status: 503 })
    })
  }
  const found = async (q: string) => (await call({ q })).body.map((place: any) => `${place.name} ${place.lat}`)

  it('offers the Czech town before places of the same name abroad', async () => {
    mockPlaces(
      [['Möst', 'DE', 'PPL', 0, 51.66, 12.36], ['Most', 'HR', 'PPL', 0, 45.47, 13.94], ['Most', 'CZ', 'PPLA2', 63856, 50.5, 13.64]],
      [['Most', 'CZ', 'PPLA2', 63856, 50.5, 13.64]],
    )
    expect((await found('Most'))[0]).toBe('Most 50.5')
  })

  it.each(['Kolín', 'kolin', 'Kol'])('finds Kolín for "%s", also when the worldwide list has no room for it', async (typed) => {
    mockPlaces(
      [['Kol', 'SD', 'PPL', 0, 13.9, 31.1], ['Kolin', 'PL', 'PPL', 640, 53.24, 15.2], ['Kolin', 'US', 'PPL', 0, 31.24, -92.55]],
      [['Kolín', 'CZ', 'PPL', 33392, 50.03, 15.2]],
    )
    expect((await found(typed))[0]).toBe('Kolín 50.03')
  })

  it('still offers the foreign city before a Czech village of the same name', async () => {
    mockPlaces([['Benátky', 'IT', 'PPLA', 51298, 45.44, 12.33]], [['Benátky', 'CZ', 'PPL', 190, 49.75, 16.33]])
    expect(await found('Benátky')).toEqual(['Benátky 45.44', 'Benátky 49.75'])
  })

  it('offers the city that begins with the name before villages of exactly that name', async () => {
    mockPlaces([], [['Ústí', 'CZ', 'PPL', 560, 49.31, 17.95], ['Ústí nad Labem', 'CZ', 'PPLA', 90378, 50.66, 14.03]])
    expect(await found('Ústí')).toEqual(['Ústí nad Labem 50.66', 'Ústí 49.31'])
  })

  it('names a town once, not again as its airfield, and keeps distant villages apart', async () => {
    mockPlaces([], [
      ['Breclav', 'CZ', 'AIRF', 0, 48.79, 16.892], ['Břeclav', 'CZ', 'PPLA2', 25789, 48.759, 16.882],
      ['Břeclav', 'CZ', 'PPL', 0, 49.9, 14.1],
    ])
    expect(await found('Břeclav')).toEqual(['Břeclav 48.759', 'Břeclav 49.9'])
  })

  it('leads to Ukraine for the spellings of Chernobyl, not to the Czech hamlet', async () => {
    mockPlaces([['Chornobyl', 'UA', 'PPL', 500, 51.27, 30.22]], [['Černobyl', 'CZ', 'PPL', 0, 50.45, 14.95]])
    expect((await found('Chernobyl'))[0]).toBe('Chornobyl 51.27')
  })

  it.each([
    ['London', ['Londýn', 'GB', 'PPLC', 8961989, 51.51, -0.13], ['London', 'CA', 'PPL', 422324, 42.98, -81.23]],
    ['Paris', ['Paříž', 'FR', 'PPLC', 2138551, 48.85, 2.35], ['Paris', 'US', 'PPLA2', 24782, 33.66, -95.56]],
    ['Dresden', ['Drážďany', 'DE', 'PPLA', 556227, 51.05, 13.74], ['Dresden', 'US', 'PPL', 3005, 36.29, -88.71]],
    ['Florence', ['Florencie', 'IT', 'PPLA', 349296, 43.78, 11.25], ['Florence', 'US', 'PPLA2', 40059, 34.8, -87.68]],
  ] satisfies [string, Entry, Entry][])('knows that "%s" is a name of a city that Open-Meteo calls in Czech', async (typed, city, namesake) => {
    mockPlaces([namesake, city], [])
    expect((await found(typed))[0]).toBe(`${city[0]} ${city[4]}`)
  })

  it.each([
    ['Wien', 'Vídeň', ['Vídeň', 'AT', 'PPLC', 1691468, 48.21, 16.37]],
    ['Venice', 'Benátky', ['Benátky', 'IT', 'PPLA', 51298, 45.44, 12.33]],
  ] satisfies [string, string, Entry][])('asks for %s under its Czech name too, also when a namesake is found', async (typed, czechName, city) => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.includes('open-meteo')) return Response.json(url.includes('photon') ? { features: [] } : [])
      const asked = new URL(url).searchParams.get('name')
      const namesake: Entry = [typed, 'US', 'PPL', 20748, 27.1, -82.45]
      return Response.json({ results: [toOpenMeteo(asked === czechName ? city : namesake)] })
    })
    expect((await found(typed))[0]).toBe(`${czechName} ${city[4]}`)
  })

  it('does not let caches keep an answer without the Czech places', async () => {
    mockPlaces([['Most', 'SI', 'PPL', 0, 45.9, 15.3]], null)
    expect((await call({ q: 'Most' })).cacheControl).toBe('no-store')
  })

  it('collapses nearby Roman-numeral town parts into the main town unless asked for directly', async () => {
    mockPlaces([], [
      ['Klatovy', 'CZ', 'PPL', 22000, 49.39552, 13.29505],
      ['Klatovy V', 'CZ', 'PPLL', 0, 49.3967, 13.30478],
    ])
    expect(await found('klatovy')).toEqual(['Klatovy 49.39552'])
    expect(await found('Klatovy V')).toEqual(['Klatovy 49.39552', 'Klatovy V 49.3967'])
  })

  it('drops SO ORP and SO POÚ administrative noise from Photon', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('open-meteo')) {
        return Response.json({
          results: [{ name: 'Český Krumlov', country_code: 'CZ', feature_code: 'PPL', population: 13000, latitude: 48.81, longitude: 14.32 }],
        })
      }
      if (url.includes('photon')) {
        return Response.json({
          features: [
            {
              geometry: { coordinates: [14.32, 48.81] },
              properties: { name: 'SO ORP Český Krumlov', osm_key: 'boundary', osm_value: 'administrative', countrycode: 'CZ' },
            },
            {
              geometry: { coordinates: [14.32, 48.81] },
              properties: { name: 'SO POÚ Český Krumlov', osm_key: 'boundary', osm_value: 'administrative', countrycode: 'CZ' },
            },
          ],
        })
      }
      return Response.json([])
    })
    expect((await call({ q: 'Český Krumlov' })).body.map((item: any) => item.name)).toEqual(['Český Krumlov'])
  })

  /** As recorded on 1 January 2027, cut to the fields that matter. */
  function mockNominatim(items: unknown[], czech: Entry[] = [], world: Entry[] = []) {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('nominatim')) return Response.json(items)
      if (url.includes('photon')) return Response.json({ features: [] })
      return Response.json({ results: (url.includes('countryCode=CZ') ? czech : world).map(toOpenMeteo) })
    })
  }
  const prague = { road: 'Vodičkova', city: 'Praha', country: 'Česko', country_code: 'cz' }
  const czechPeak = (name: string, village: string, lat: string, lon: string) => ({
    name, class: 'natural', type: 'peak', lat, lon, address: { peak: name, village, country: 'Česko', country_code: 'cz' },
  })

  it('offers the typed address once, not the shops and pubs in the house', async () => {
    mockNominatim([
      { name: 'Lady Moda', class: 'shop', type: 'clothes', lat: '50.0790462', lon: '14.4221590', address: { ...prague, house_number: '677/10' } },
      { name: '', class: 'place', type: 'house', lat: '50.0789819', lon: '14.4221049', address: { ...prague, house_number: '677/10' } },
      { name: 'punktura', class: 'shop', type: 'clothes', lat: '50.0789825', lon: '14.4221052', address: { ...prague, house_number: '10' } },
    ])
    const { body } = await call({ q: 'Vodičkova 10 Praha' })
    expect(body).toHaveLength(1)
    expect(body[0]).toMatchObject({ name: 'Vodičkova 677/10', label: 'adresa', subtitle: 'Praha, Česko', fullName: 'Vodičkova 677/10, Praha, Česko' })
  })

  it('keeps the same address in two neighbouring towns apart', async () => {
    const house = (village: string, lat: string) => ({
      name: '', class: 'place', type: 'house', lat, lon: '16.60', address: { house_number: '10', road: 'Masarykova', village, country_code: 'cz' },
    })
    mockNominatim([house('Modřice', '49.130'), house('Želešice', '49.117')])
    expect((await call({ q: 'Masarykova 10' })).body.map((item: any) => item.subtitle)).toEqual(['Modřice', 'Želešice'])
  })

  it('keeps the name of a place that was typed by name, without calling it a town', async () => {
    mockNominatim([{
      name: 'Právnická fakulta MU', class: 'amenity', type: 'university', lat: '49.2083559', lon: '16.5925236',
      address: { house_number: '70', road: 'Veveří', city: 'Brno', country: 'Česko', country_code: 'cz' },
    }])
    expect((await call({ q: 'právnická fakulta' })).body[0]).toMatchObject({ name: 'Právnická fakulta MU', label: null })
  })

  it('calls a street a street', async () => {
    mockNominatim([{ name: 'Masarykova', class: 'highway', type: 'pedestrian', lat: '49.1925945', lon: '16.6103204', address: { road: 'Masarykova', city: 'Brno', country: 'Česko', country_code: 'cz' } }])
    expect((await call({ q: 'Masarykova Brno' })).body[0]).toMatchObject({ name: 'Masarykova', label: 'ulice', subtitle: 'Brno, Česko' })
  })

  it.each(['Sněžka', 'snezka'])('offers the highest Czech mountain first for "%s", not a hill near Třebíč', async (typed) => {
    mockNominatim(
      [czechPeak('Sněžka', 'Rohy', '49.3136771', '16.0210437')],
      [['Sněžka', 'CZ', 'MT', 0, 50.73609, 15.73979], ['Sněžka', 'CZ', 'MT', 0, 49.79215, 16.39515]],
    )
    const { body } = await call({ q: typed })
    expect(body[0]).toMatchObject({ lat: 50.73609, label: 'vrchol' })
    expect(body.map((item: any) => item.label)).toEqual(['vrchol', 'vrchol', 'vrchol'])
  })

  it('offers the Czech mountain before a foreign town, but after a Czech village of that name', async () => {
    const peak: Entry = ['Lysá hora', 'CZ', 'MT', 0, 49.54587, 18.44828]
    mockPlaces([['Lysa Hora', 'UA', 'PPL', 7500, 48.17, 31.09]], [peak])
    expect((await found('Lysá hora'))[0]).toBe('Lysá hora 49.54587')
    mockPlaces([], [peak, ['Lysá hora', 'CZ', 'PPL', 0, 50.1, 14.1]])
    expect((await found('Lysá hora'))[0]).toBe('Lysá hora 50.1')
  })
})
