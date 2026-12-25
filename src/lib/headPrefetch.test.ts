import { afterEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_CACHE_KEY } from '@/config/placeImage'
import { RADAR_PAGE_ZOOM, RADAR_SOURCE_KEY, type RadarSource } from '@/config/radar'
import { SHOW_FIELD_SOURCES_KEY } from '@/hooks/useShowFieldSources'
import { LOCATION_KEY } from '@/store/weatherStore'
import { framesFromCatalog, latestObservationIndex } from '@/utils/radarFrames'
import { piecesOf, tilesInView } from '@/utils/radarTiles'
import { headPrefetchScript, homeUrl, placeImageUrl, takePrefetched } from './headPrefetch'

// What the hooks will ask for: a different URL would mean paying for every request twice.
const PRAHA = { name: 'Praha', lat: 50.0755, lon: 14.4 }
const HOME = homeUrl(PRAHA)
const IMAGE = placeImageUrl(PRAHA)

type Page = {
  storage?: Record<string, string>
  pathname?: string
  permission?: PermissionState | 'unsupported'
  geo?: object
  radar?: object
}

async function runScript({ storage = {}, pathname = '/', permission = 'prompt', geo = {}, radar = {} }: Page) {
  const fetched: string[] = []
  vi.stubGlobal('window', {})
  const permissions = permission === 'unsupported' ? undefined : { query: async () => ({ state: permission }) }
  new Function('window', 'document', 'location', 'localStorage', 'navigator', 'innerWidth', 'innerHeight', 'fetch', headPrefetchScript())(
    window,
    { getElementById: () => null, readyState: 'complete' },
    { pathname },
    { getItem: (key: string) => storage[key] ?? null },
    { permissions },
    390,
    844,
    async (url: string) => {
      fetched.push(url)
      return Response.json(url.startsWith('/api/geo') ? geo : radar)
    },
  )
  await new Promise((resolve) => setTimeout(resolve, 5))
  return fetched
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const saved = { [LOCATION_KEY]: JSON.stringify(PRAHA) }

describe('head prefetch with a saved place', () => {
  it('requests the weather and the photo with the URLs the hooks build', async () => {
    expect(await runScript({ storage: saved })).toEqual([HOME, IMAGE])

    const village = { name: 'Lípa (okres Zlín)', fullName: 'Lípa, Zlínský kraj & okolí', lat: 49.2, lon: -0.00049 }
    expect(await runScript({ storage: { [LOCATION_KEY]: JSON.stringify(village) } })).toEqual([
      homeUrl(village),
      placeImageUrl(village),
    ])
  })

  it('asks for the sources of every hour only when the visitor turned them on', async () => {
    expect(HOME).toContain('view=compact')
    expect(await runScript({ storage: { ...saved, [SHOW_FIELD_SOURCES_KEY]: '1' } })).toEqual([homeUrl(PRAHA, true), IMAGE])
  })

  it('skips a photo that is already remembered for the area', async () => {
    const storage = { ...saved, [IMAGE_CACHE_KEY]: JSON.stringify({ '50.1,14.4:praha': {} }) }
    expect(await runScript({ storage })).toEqual([HOME])
  })

  it('stays quiet on other pages and never throws on broken storage', async () => {
    expect(await runScript({ storage: saved, pathname: '/hydro' })).toEqual([])
    expect(await runScript({ storage: { [LOCATION_KEY]: '{broken' } })).toEqual([])
  })
})

describe('head prefetch on the radar page', () => {
  const tileList = { host: 'https://tiles.test', radar: { past: [{ time: 600, path: '/a' }, { time: 1200, path: '/b' }], nowcast: [{ time: 1800, path: '/c' }] } }
  const imageList = {
    frames: [
      { id: 'h', type: 'history', time: '2026-12-24T22:15:00Z', url: '/api/chmi-radar?action=image&file=h' },
      { id: 'f', type: 'nowcast', time: '2026-12-24T22:25:00Z', url: '/api/chmi-radar?action=image&file=f' },
    ],
  }

  /** What the map itself will ask for first. */
  function newestPictures(source: RadarSource, catalog: object, place: { lat: number; lon: number }) {
    const frames = framesFromCatalog(source, catalog)
    const newest = frames[latestObservationIndex(frames)]
    if (source === 'chmi') return [newest.url]
    return piecesOf(newest, tilesInView(place, RADAR_PAGE_ZOOM, 390, 844), place).map(({ url }) => url)
  }

  it.each([
    [undefined, 'librewxr', '/api/librewxr', tileList],
    ['librewxr', 'librewxr', '/api/librewxr', tileList],
    ['rainviewer', 'rainviewer', '/api/rainviewer', tileList],
    ['chmi', 'chmi', '/api/chmi-radar?action=frames', imageList],
  ] as const)('with %s chosen loads the list and exactly the pictures the map shows first', async (stored, source, list, catalog) => {
    for (const place of [{ lat: 50.0755, lon: 14.4 }, { lat: 49.195, lon: 16.607 }, { lat: -33.87, lon: 151.21 }]) {
      const storage = { [LOCATION_KEY]: JSON.stringify(place), ...(stored ? { [RADAR_SOURCE_KEY]: stored } : {}) }
      const [first, ...pictures] = await runScript({ storage, pathname: '/radar', radar: catalog })
      expect(first).toBe(list)
      expect(pictures.sort()).toEqual(newestPictures(source, catalog, place).sort())
    }
  })

  it('looks at the default place until there is another, and survives a list without pictures', async () => {
    expect((await runScript({ pathname: '/radar', radar: tileList })).length).toBeGreaterThan(1)
    expect(await runScript({ pathname: '/radar', radar: { radar: { past: [] } } })).toEqual(['/api/librewxr'])
  })
})

describe('head prefetch on a first visit', () => {
  const geo = { ...PRAHA, accuracy: 'ip' }

  it('asks for the network estimate and continues with its place', async () => {
    expect(await runScript({ geo })).toEqual(['/api/geo', HOME, IMAGE])
    expect(await runScript({ geo, permission: 'unsupported' })).toEqual(['/api/geo', HOME, IMAGE])
  })

  it('leaves a guess that knows only the country to the app', async () => {
    expect(await runScript({ geo: { ...geo, accuracy: 'country' } })).toEqual(['/api/geo'])
  })

  it('spends nothing when GPS is about to answer', async () => {
    expect(await runScript({ geo, permission: 'granted' })).toEqual([])
  })

  it('leaves the estimate readable for the app', async () => {
    await runScript({ geo })
    const response = await takePrefetched('geo', '/api/geo')
    expect(await response!.json()).toEqual(geo)
  })
})

describe('takePrefetched', () => {
  it('hands each request out once, and only for the URL it was made for', async () => {
    await runScript({ storage: saved })
    expect(takePrefetched('home', HOME)).toBeInstanceOf(Promise)
    expect(takePrefetched('home', HOME)).toBeNull()

    await runScript({ storage: saved })
    expect(takePrefetched('home', '/api/home?lat=49.195&lon=16.607')).toBeNull()
    expect(takePrefetched('home', HOME)).toBeNull()
  })

  it('never returns an answer from minutes ago', async () => {
    await runScript({ storage: saved })
    vi.useFakeTimers({ now: Date.now() + 5 * 60 * 1000 })
    expect(takePrefetched('home', HOME)).toBeNull()
  })
})
