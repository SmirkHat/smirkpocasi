import { afterEach, describe, expect, it, vi } from 'vitest'
import { RADAR_PAGE_ZOOM, RADAR_SOURCE_KEY, type RadarSource } from '@/config/radar'
import { SHOW_HOURLY_CALCULATIONS_KEY } from '@/lib/showFieldSources'
import { LOCATION_KEY } from '@/store/weatherStore'
import { framesFromCatalog, latestObservationIndex } from '@/utils/radarFrames'
import { piecesOf, tilesInView } from '@/utils/radarTiles'
import { headPrefetchScript, takePrefetched } from './headPrefetch'
import { firstAnswerUrl, homeUrl } from './homeRequests'
import { AIR_MAP_PATH } from './pageRequests'

// What the hooks will ask for: a different URL would mean paying for every request twice.
const PRAHA = { name: 'Praha', lat: 50.0755, lon: 14.4 }
const HOME = homeUrl(PRAHA)
const FIRST = firstAnswerUrl(PRAHA)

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
    { documentElement: { style: { setProperty: () => undefined } } },
    { pathname },
    { getItem: (key: string) => storage[key] ?? null },
    { permissions },
    390,
    844,
    async (url: string) => {
      fetched.push(url)
      return Response.json(url === '/api/home?view=quick' ? { quick: true, place: geo } : radar)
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
  it('requests the weather and the first answer with the URLs the hooks build', async () => {
    expect(await runScript({ storage: saved })).toEqual([HOME, FIRST])

    const village = { name: 'Lípa (okres Zlín)', fullName: 'Lípa, Zlínský kraj & okolí', lat: 49.2, lon: -0.00049 }
    expect(await runScript({ storage: { [LOCATION_KEY]: JSON.stringify(village) } })).toEqual([homeUrl(village), firstAnswerUrl(village)])
  })

  it('asks for the full bundle only when the visitor turned on hourly calculations', async () => {
    expect(HOME).toContain('view=compact')
    expect(await runScript({ storage: { ...saved, [SHOW_HOURLY_CALCULATIONS_KEY]: '1' } })).toEqual([homeUrl(PRAHA, true), FIRST])
  })

  it('stays quiet on other pages and never throws on broken storage', async () => {
    expect(await runScript({ storage: saved, pathname: '/settings' })).toEqual([])
    expect(await runScript({ pathname: '/hydro' })).toEqual([])
    // A broken place is no place, as on a first visit.
    expect(await runScript({ storage: { [LOCATION_KEY]: '{broken' } })).toEqual(['/api/home?view=quick', '/api/geo'])
  })
})

it('asks for what a page opens with, by the address the page uses', async () => {
  expect(await runScript({ pathname: '/benchmark' })).toEqual(['/api/benchmark?dataset=live&field=temperature'])
  expect(await runScript({ pathname: '/ovzdusi' })).toEqual([AIR_MAP_PATH])
})

it('asks for the rivers on the water page with the address of the page itself', async () => {
  expect(await runScript({ storage: saved, pathname: '/hydro' })).toEqual([`/api/hydro?lat=${PRAHA.lat}&lon=${PRAHA.lon}`])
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

  it('asks where the visitor is and what the weather is there at once, and continues with that place', async () => {
    expect(await runScript({ geo })).toEqual(['/api/home?view=quick', HOME])
    expect(await runScript({ geo, permission: 'unsupported' })).toEqual(['/api/home?view=quick', HOME])
  })

  it('leaves a guess that knows only the country to the app', async () => {
    expect(await runScript({ geo: { ...geo, accuracy: 'country' } })).toEqual(['/api/home?view=quick'])
  })

  it('spends nothing when GPS is about to answer', async () => {
    expect(await runScript({ geo, permission: 'granted' })).toEqual([])
  })

  it('has the app wait for that place instead of asking for it again', async () => {
    void runScript({ geo })
    await Promise.resolve()
    await Promise.resolve()
    const response = await takePrefetched('geo', '/api/geo')
    expect(await response!.json()).toEqual(geo)
  })

  it('leaves the estimate and the first answer for the app', async () => {
    await runScript({ geo })
    const response = await takePrefetched('geo', '/api/geo')
    expect(await response!.json()).toEqual(geo)
    expect(takePrefetched('first', FIRST)).toBeInstanceOf(Promise)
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
