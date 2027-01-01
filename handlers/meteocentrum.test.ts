import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { runLegacyHandler, runLegacyJson } from '../src/server/runLegacyHandler'
import { normalizeMeteocentrum } from '../src/api/normalizers/meteocentrum'

// Both pages were recorded from the live site on 31 December 2026 and cut to the parts the parsers read.
const PAGE = readFileSync(new URL('./fixtures/meteocentrum-praha.html', import.meta.url), 'utf8')
const METEOGRAM = readFileSync(new URL('./fixtures/meteocentrum-meteogram-praha.html', import.meta.url), 'utf8')

const searchAnswer = (slug: string, name: string, lat: string, lon: string) =>
  JSON.stringify([
    {
      name,
      name_local: name,
      place_id: slug,
      adm_area1_local: 'Hlavní město Praha',
      country_local: 'Česko',
      country_iso: 'CZ',
      lat,
      lon,
      timezone: 'Europe/Prague',
      elevation: 202,
      population: 1_165_581,
      type: 'settlement',
      link_forecast: `/predpoved-pocasi/${slug}`,
    },
  ])

/** The reading page, cut to the table and the temperatures the parser reads. */
const READING = `<div class="actual-weather-temperature">9°C</div>
  <div class="actual-weather-temperature-feel">pocitově 6°C</div>
  <table class="actual-weather-table">
    <tr><th>vítr</th><td>14 km/h</td></tr>
    <tr><th>nárazy větru</th><td>29 km/h</td></tr>
    <tr><th>tlak</th><td>1000 hPa</td></tr>
    <tr><th>vlhkost</th><td>71 %</td></tr>
    <tr><th>oblačnost</th><td>93 %</td></tr>
    <tr><th>rosný bod</th><td>3°C</td></tr>
  </table>`

function stubUpstream() {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.startsWith('https://photon.komoot.io/reverse')) {
        return Response.json({ features: [{ properties: { city: 'Praha', county: 'Hlavní město Praha' } }] })
      }
      if (url.startsWith('https://www.meteocentrum.cz/json-hledat/')) {
        if (url.includes('/smichov')) {
          return new Response(searchAnswer('smichov-3065743', 'Smíchov', '50.07016N', '14.40492E'), { status: 200 })
        }
        return new Response(searchAnswer('praha', 'Praha', '50.08804N', '14.42076E'), { status: 200 })
      }
      if (url.startsWith('https://www.meteocentrum.cz/aktualni-pocasi/')) return new Response(READING, { status: 200 })
      if (url.startsWith('https://www.meteocentrum.cz/meteogram/')) return new Response(METEOGRAM, { status: 200 })
      return new Response(PAGE, { status: 200 })
    }),
  )
  return calls
}

/** A handler with an empty cache: the answer of the previous test must not be found again. */
async function freshHandler() {
  vi.resetModules()
  return (await import('./meteocentrum')).default
}

describe('/api/meteocentrum', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-31T14:00:00+01:00'))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('answers with the meteogram alone unless another part is asked for', async () => {
    const calls = stubUpstream()
    const handler = await freshHandler()
    const body: any = await runLegacyJson(handler as any, { place: 'praha' })
    expect(body.place).toMatchObject({ name: 'Praha', slug: 'praha' })
    expect(body.meteogram.hourly.data).toHaveLength(3)
    expect(body.meteogram.hourly.data[0]).toMatchObject({ temperature: 8, icon: 7, summary: 'Zataženo' })
    expect(body.forecast).toBeUndefined()
    expect(calls.filter((url) => url.includes('/predpoved-pocasi/'))).toHaveLength(0)
  })

  it('adds the rendered page and the reading when asked', async () => {
    stubUpstream()
    const handler = await freshHandler()
    const body: any = await runLegacyJson(handler as any, { place: 'praha', parts: 'meteogram,forecast,observation' })
    expect(body.forecast.current).toMatchObject({ temperature: 8, iconNumber: 7 })
    expect(body.forecast.hours).toHaveLength(10)
    expect(body.forecast.days).toHaveLength(6)
    expect(body.forecast.alerts[0].title).toBe('Silný vítr')
    expect(body.observation).toMatchObject({ temperature: 9, apparentTemperature: 6 })
    expect(body.observation.readings.tlak).toEqual({ value: 1000, unit: 'hPa' })
  })

  it('finds the place of a name, and of coordinates through their name', async () => {
    stubUpstream()
    const handler = await freshHandler()
    const byName: any = await runLegacyJson(handler as any, { q: 'Praha' })
    expect(byName.place.slug).toBe('praha')
    const byPoint: any = await runLegacyJson(handler as any, { lat: '50.08', lon: '14.42' })
    expect(byPoint.place.slug).toBe('praha')
    expect(byPoint.place.lat).toBe(50.08804)
  })

  it('reads a slug with an OSM id by the name in front of it', async () => {
    const calls = stubUpstream()
    const handler = await freshHandler()
    const body: any = await runLegacyJson(handler as any, { place: 'smichov-3065743' })
    expect(calls.some((url) => url.endsWith('/json-hledat/smichov?type=Forecast'))).toBe(true)
    expect(body.place).toMatchObject({ slug: 'smichov-3065743', name: 'Smíchov', lat: 50.07016 })
  })

  it('ignores a part it does not know', async () => {
    stubUpstream()
    const handler = await freshHandler()
    const body: any = await runLegacyJson(handler as any, { place: 'praha', parts: 'radar' })
    expect(Object.keys(body)).toContain('meteogram')
  })

  it('keeps the answer for five minutes, then asks again', async () => {
    const calls = stubUpstream()
    const handler = await freshHandler()
    const pages = () => calls.filter((url) => url.endsWith('/meteogram/praha')).length
    await runLegacyJson(handler as any, { place: 'praha' })
    expect(pages()).toBe(1)

    vi.mocked(Date.now).mockReturnValue(Date.parse('2026-12-31T14:04:59+01:00'))
    await runLegacyJson(handler as any, { place: 'praha' })
    expect(pages()).toBe(1)

    vi.mocked(Date.now).mockReturnValue(Date.parse('2026-12-31T14:05:01+01:00'))
    await runLegacyJson(handler as any, { place: 'praha' })
    expect(pages()).toBe(2)
  })

  it('says what is missing instead of guessing', async () => {
    stubUpstream()
    const handler = await freshHandler()
    const none = await runLegacyHandler(handler as any, {})
    expect(none.ok).toBe(false)
    if (none.ok === false) expect(none.status).toBe(400)

    const emptyCoords = await runLegacyHandler(handler as any, { lat: '', lon: '' })
    expect(emptyCoords.ok).toBe(false)
    if (emptyCoords.ok === false) expect(emptyCoords.status).toBe(400)

    const badSlug = await runLegacyHandler(handler as any, { place: 'Praha 1!' })
    expect(badSlug.ok).toBe(false)
    if (badSlug.ok === false) expect(badSlug.status).toBe(400)
  })

  it('reuses resolved coordinates after the forecast cache expires', async () => {
    const calls = stubUpstream()
    const handler = await freshHandler()
    const lookups = () =>
      calls.filter((url) => url.startsWith('https://photon.komoot.io/reverse') || url.includes('/json-hledat/')).length
    const meteograms = () => calls.filter((url) => url.endsWith('/meteogram/praha')).length

    await runLegacyJson(handler as any, { lat: '50.08', lon: '14.42' })
    expect(lookups()).toBe(2)
    expect(meteograms()).toBe(1)

    vi.mocked(Date.now).mockReturnValue(Date.parse('2026-12-31T14:06:00+01:00'))
    await runLegacyJson(handler as any, { lat: '50.08', lon: '14.42' })
    expect(lookups()).toBe(2)
    expect(meteograms()).toBe(2)
  })

  it('writes a searchable link without the OSM suffix', async () => {
    stubUpstream()
    const handler = await freshHandler()
    const body: any = await runLegacyJson(handler as any, { place: 'smichov-3065743' })
    expect(body.links.search).toBe('https://www.meteocentrum.cz/json-hledat/smichov?type=Forecast')
  })

  it('reports an upstream failure as one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })))
    const handler = await freshHandler()
    const failed = await runLegacyHandler(handler as any, { place: 'praha' })
    expect(failed.ok).toBe(false)
    if (failed.ok === false) expect(failed.status).toBe(502)
  })

  it('gives the consensus a source it can use', async () => {
    stubUpstream()
    const handler = await freshHandler()
    const body: any = await runLegacyJson(handler as any, { place: 'praha', parts: 'meteogram,forecast,observation' })
    expect(normalizeMeteocentrum(body)).toMatchObject({
      id: 'meteocentrum',
      // The reading page wins for temperature, the reading's wind is in km/h while the meteogram's is in m/s.
      temperature: 9,
      apparentTemperature: 6,
      // Zataženo is Meteosource icon 7, which both sides read as WMO 3.
      weatherCode: 3,
      windSpeed: 14,
      windGust: 29,
      humidity: 71,
      pressure: 1000,
      cloudCover: 93,
      dewPoint: 3,
      visibility: 24140,
      sunrise: 480,
      sunset: 969,
    })
  })

  it('reads the meteogram alone into the same numbers', async () => {
    stubUpstream()
    const handler = await freshHandler()
    const body: any = await runLegacyJson(handler as any, { place: 'praha' })
    expect(normalizeMeteocentrum(body)).toMatchObject({
      temperature: 8,
      // 4.6 m/s in the payload, as the page writes 18 km/h for the same hour.
      windSpeed: 16.56,
      windGust: 33.12,
      windDirection: 208,
      humidity: 87,
      pressure: 1000,
      cloudCover: 95,
      dewPoint: 6,
      visibility: 24140,
      uvIndex: 0.08,
    })
  })
})
