import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { takePrefetched } from '@/lib/headPrefetch'
import { firstAnswerUrl, homeUrl } from '@/lib/homeRequests'
import { useWeatherStore } from '@/store/weatherStore'
import { HOME_CACHE_KEY, withClientMeta } from '@/utils/homeBundles'
import { loadChosenPlace } from './useHomeBundle'

const PRAHA = { name: 'Praha', lat: 50.0755, lon: 14.4378 }
const BRNO = { name: 'Brno', lat: 49.195, lon: 16.607 }
const fetched = vi.fn(async (_url: string) => Response.json({}))
const storage: Record<string, string> = {}

function open(pathname: string) {
  vi.stubGlobal('window', { location: { pathname } })
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage[key] ?? null })
  vi.stubGlobal('fetch', fetched)
  useWeatherStore.setState({ location: PRAHA })
}

beforeEach(() => {
  fetched.mockClear()
  delete storage[HOME_CACHE_KEY]
})
afterEach(() => vi.unstubAllGlobals())

it('asks for the chosen place once, and the page takes that request over', () => {
  open('/')
  loadChosenPlace(BRNO)
  expect(fetched.mock.calls).toEqual([[homeUrl(BRNO)], [firstAnswerUrl(BRNO)]])
  expect(takePrefetched('home', homeUrl(BRNO))).toBeInstanceOf(Promise)
  expect(takePrefetched('first', firstAnswerUrl(BRNO))).toBeInstanceOf(Promise)
})

it('spends no calls to providers on weather nobody will see', () => {
  open('/')
  loadChosenPlace(PRAHA)
  open('/hydro')
  loadChosenPlace(BRNO)
  expect(fetched).not.toHaveBeenCalled()
})

it('does not repeat what was loaded within the last minute', () => {
  open('/')
  const bundle = (age: number) => {
    const at = Date.now() - age
    const answer = { consensus: {}, requestLat: BRNO.lat, requestLon: BRNO.lon, updatedAt: new Date(at).toISOString() }
    return JSON.stringify(withClientMeta(answer, new Headers({ Date: new Date(at).toUTCString() }), at))
  }
  storage[HOME_CACHE_KEY] = bundle(30_000)
  loadChosenPlace(BRNO)
  expect(fetched).not.toHaveBeenCalled()
  storage[HOME_CACHE_KEY] = bundle(120_000)
  loadChosenPlace(BRNO)
  // Its forecast stands in until the new answer comes, so the first answer is not needed.
  expect(fetched.mock.calls).toEqual([[homeUrl(BRNO)]])
})
