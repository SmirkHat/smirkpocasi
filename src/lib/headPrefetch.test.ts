import { afterEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_CACHE_KEY } from '@/config/placeImage'
import { LOCATION_KEY } from '@/store/weatherStore'
import { headPrefetchScript, takePrefetched } from './headPrefetch'

const HOME = '/api/home?lat=50.075&lon=14.400'
const IMAGE = '/api/place-image?lat=50.0755&lon=14.4&name=Praha&version=v22'

type Page = {
  storage?: Record<string, string>
  pathname?: string
  permission?: PermissionState | 'unsupported'
  geo?: object
}

async function runScript({ storage = {}, pathname = '/', permission = 'prompt', geo = {} }: Page) {
  const fetched: string[] = []
  vi.stubGlobal('window', {})
  const permissions = permission === 'unsupported' ? undefined : { query: async () => ({ state: permission }) }
  new Function('window', 'location', 'localStorage', 'navigator', 'fetch', headPrefetchScript())(
    window,
    { pathname },
    { getItem: (key: string) => storage[key] ?? null },
    { permissions },
    async (url: string) => {
      fetched.push(url)
      return Response.json(url.startsWith('/api/geo') ? geo : {})
    },
  )
  await new Promise((resolve) => setTimeout(resolve, 5))
  return fetched
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const saved = { [LOCATION_KEY]: JSON.stringify({ name: 'Praha', lat: 50.0755, lon: 14.4 }) }

describe('head prefetch with a saved place', () => {
  it('requests the weather and the photo with the URLs the hooks build', async () => {
    expect(await runScript({ storage: saved })).toEqual([HOME, IMAGE])
  })

  it('skips a photo that is already remembered for the area', async () => {
    const storage = { ...saved, [IMAGE_CACHE_KEY]: JSON.stringify({ '50.1,14.4:praha': {} }) }
    expect(await runScript({ storage })).toEqual([HOME])
  })

  it('stays quiet on other pages and never throws on broken storage', async () => {
    expect(await runScript({ storage: saved, pathname: '/radar' })).toEqual([])
    expect(await runScript({ storage: { [LOCATION_KEY]: '{broken' } })).toEqual([])
  })
})

describe('head prefetch on a first visit', () => {
  const geo = { name: 'Praha', lat: 50.0755, lon: 14.4, accuracy: 'ip' }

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
