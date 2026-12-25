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

  it('prefers a featured wide panorama over a portrait infobox photo and skips plaques', async () => {
    const commonsPage = (id: number, title: string, width: number, height: number, assessments = '', categories = '') => ({
      pageid: id,
      title,
      coordinates: [{ lat: 50.075, lon: 14.438 }],
      imageinfo: [
        {
          url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${encodeURIComponent(title.replace(/^File:/, ''))}`,
          thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${encodeURIComponent(title.replace(/^File:/, ''))}/1920px-${encodeURIComponent(title.replace(/^File:/, ''))}`,
          descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
          width,
          height,
          timestamp: '2025-06-01T12:00:00Z',
          extmetadata: {
            Artist: { value: 'Fotograf' },
            LicenseShortName: { value: 'CC BY-SA 4.0' },
            Assessments: { value: assessments },
            Categories: { value: categories },
          },
        },
      ],
    })

    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input)
      if (url.hostname.includes('wikipedia.org') || url.hostname.includes('wikivoyage.org')) {
        if (url.searchParams.get('prop')?.includes('pageimages')) {
          return Response.json({
            query: {
              pages: {
                1: {
                  pageid: 1,
                  title: 'Testtown',
                  fullurl: 'https://cs.wikipedia.org/wiki/Testtown',
                  pageimage: 'Tower_portrait.jpg',
                  coordinates: [{ lat: 50.075, lon: 14.438 }],
                  pageprops: {},
                },
              },
            },
          })
        }
        return Response.json({ query: { pages: {} } })
      }
      if (url.searchParams.get('generator') === 'search') {
        return Response.json({
          query: {
            pages: {
              10: commonsPage(10, 'File:Testtown_plaque.jpg', 2400, 1600, 'featured', 'Testtown plaques'),
              11: commonsPage(11, 'File:Testtown_panorama_sunset.jpg', 2400, 1350, 'featured', 'Testtown panorama'),
            },
          },
        })
      }
      return Response.json({
        query: {
          pages: {
            2: commonsPage(2, 'File:Tower_portrait.jpg', 600, 1200, '', 'Testtown'),
          },
        },
      })
    }))

    const headers: Record<string, string> = {}
    let body: any
    await handler(
      { query: { lat: '50.075', lon: '14.438', name: 'Testtown' } },
      { setHeader: (k: string, v: string) => { headers[k] = v }, status() { return this }, json: (p: unknown) => { body = p } },
    )
    expect(body.fileTitle).toBe('Testtown_panorama_sunset.jpg')
    expect(body.assessments).toBe('featured')
  })

  it('never lets a newer post office from the article gallery beat the town main photo', async () => {
    const fileInfo = (id: number, title: string, width: number, height: number, timestamp: string, categories: string) => ({
      pageid: id,
      title,
      imageinfo: [
        {
          url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${encodeURIComponent(title.replace(/^File:/, ''))}`,
          thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${encodeURIComponent(title.replace(/^File:/, ''))}/1920px-${encodeURIComponent(title.replace(/^File:/, ''))}`,
          descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
          width,
          height,
          timestamp,
          extmetadata: {
            Artist: { value: 'Autor' },
            LicenseShortName: { value: 'CC BY-SA 4.0' },
            Categories: { value: categories },
          },
        },
      ],
    })

    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input)
      if (url.hostname.includes('wikipedia.org') || url.hostname.includes('wikivoyage.org')) {
        if (url.searchParams.get('prop')?.includes('pageimages')) {
          return Response.json({
            query: {
              pages: {
                1: {
                  pageid: 1,
                  title: 'Městečko',
                  fullurl: 'https://cs.wikipedia.org/wiki/M%C4%9Bste%C4%8Dko',
                  pageimage: 'Městečko_od_jihozápadu.jpg',
                  coordinates: [{ lat: 49.23, lon: 13.52 }],
                  pageprops: {},
                },
              },
            },
          })
        }
        if (url.searchParams.get('generator') === 'images') {
          return Response.json({
            query: {
              pages: {
                5: { title: 'Soubor:Městečko,_pošta.jpg', imageinfo: [{ width: 4420, height: 2577, mime: 'image/jpeg' }] },
                6: { title: 'Soubor:Městečko_od_jihozápadu.jpg', imageinfo: [{ width: 3000, height: 1908, mime: 'image/jpeg' }] },
              },
            },
          })
        }
        return Response.json({ query: { pages: {} } })
      }
      if (url.searchParams.get('prop') === 'imageinfo') {
        return Response.json({
          query: {
            pages: {
              5: fileInfo(5, 'File:Městečko, pošta.jpg', 4420, 2577, '2025-01-01T00:00:00Z', 'Post office in Městečko'),
              6: fileInfo(6, 'File:Městečko od jihozápadu.jpg', 3000, 1908, '2009-01-01T00:00:00Z', 'Views of Městečko'),
            },
          },
        })
      }
      return Response.json({ query: { pages: {} } })
    }))

    let body: any
    await handler(
      { query: { lat: '49.23', lon: '13.52', name: 'Městečko' } },
      { setHeader() {}, status() { return this }, json: (p: unknown) => { body = p } },
    )
    expect(body.fileTitle).toBe('Městečko od jihozápadu.jpg')
  })
})
