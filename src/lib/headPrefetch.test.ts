import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCATION_KEY } from '@/store/weatherStore'
import { headPrefetchScript, takePrefetched } from './headPrefetch'

function runScript(storage: Record<string, string>, pathname = '/') {
  const fetched: string[] = []
  const window: { __prefetch?: PrefetchSlots } = {}
  vi.stubGlobal('window', window)
  const fakeFetch = (url: string) => {
    fetched.push(url)
    return Promise.resolve(new Response('{}'))
  }
  new Function('window', 'location', 'localStorage', 'fetch', headPrefetchScript())(
    window,
    { pathname },
    { getItem: (key: string) => storage[key] ?? null },
    fakeFetch,
  )
  return { fetched, window }
}

afterEach(() => vi.unstubAllGlobals())

const saved = { [LOCATION_KEY]: JSON.stringify({ name: 'Praha', lat: 50.0755, lon: 14.4 }) }

describe('head prefetch', () => {
  it('requests the saved place with the same rounded URL the hook builds', () => {
    expect(runScript(saved).fetched).toEqual(['/api/home?lat=50.075&lon=14.400'])
  })

  it('stays quiet without a usable saved place and on other pages', () => {
    expect(runScript({}).fetched).toEqual([])
    expect(runScript({ [LOCATION_KEY]: '{broken' }).fetched).toEqual([])
    expect(runScript({ [LOCATION_KEY]: '{"name":"x"}' }).fetched).toEqual([])
    expect(runScript(saved, '/radar').fetched).toEqual([])
  })

  it('hands each request out once, and only for the URL it was made for', () => {
    runScript(saved)
    expect(takePrefetched('home', '/api/home?lat=50.075&lon=14.400')).toBeInstanceOf(Promise)
    expect(takePrefetched('home', '/api/home?lat=50.075&lon=14.400')).toBeNull()

    runScript(saved)
    expect(takePrefetched('home', '/api/home?lat=49.195&lon=16.607')).toBeNull()
    expect(takePrefetched('home', '/api/home?lat=50.075&lon=14.400')).toBeNull()
  })
})
