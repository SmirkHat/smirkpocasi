import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LOCATION, useWeatherStore } from './weatherStore'

const [praha, brno, lipa] = ['Praha', 'Brno', 'Lípa (okres Zlín)'].map((name, index) => ({ name, lat: 49 + index, lon: 14 }))
const order = [praha, brno, lipa]
const store = useWeatherStore.getState
const names = () => store().favorites.map((place) => place.name)

describe('favourites from storage', () => {
  afterEach(() => vi.unstubAllGlobals())

  function hydrateWith(favorites: string | null) {
    vi.stubGlobal('window', {})
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key.endsWith('favorites') ? favorites : null), setItem() {} })
    useWeatherStore.setState({ hydrated: false, location: DEFAULT_LOCATION })
    store().hydrateFromStorage()
    return names()
  }

  it.each([
    ['nothing saved', null, ['Praha']],
    ['a list', JSON.stringify([brno, lipa]), ['Brno', 'Lípa (okres Zlín)']],
    ['a list that was emptied', '[]', []],
    ['an object', '{"Brno":{"lat":49,"lon":16}}', ['Praha']],
    ['a text', '"Brno"', ['Praha']],
    ['half a file', '[{"name":"Br', ['Praha']],
    ['a list with a foreign entry', JSON.stringify([brno, null, 'Brno', { name: 'Olomouc' }, { ...lipa, lat: '49' }]), ['Brno']],
  ])('are a list of places whatever is in there: %s', (_name, saved, expected) => {
    expect(hydrateWith(saved)).toEqual(expected)
    // What the place picker does with them.
    expect(() => store().favorites.some((place) => place.name === 'Brno')).not.toThrow()
  })
})

describe('taking back a removed place', () => {
  beforeEach(() => useWeatherStore.setState({ favorites: order }))

  it('returns it to where it stood', () => {
    store().removeFavorite(brno)
    expect(names()).toEqual(['Praha', 'Lípa (okres Zlín)'])
    store().restoreFavorite(brno, order)
    expect(names()).toEqual(['Praha', 'Brno', 'Lípa (okres Zlín)'])
  })

  it('leaves the other removed places out, in whatever order they come back', () => {
    order.forEach((place) => store().removeFavorite(place))
    store().restoreFavorite(lipa, order)
    expect(names()).toEqual(['Lípa (okres Zlín)'])
    store().restoreFavorite(praha, order)
    expect(names()).toEqual(['Praha', 'Lípa (okres Zlín)'])
  })
})

describe('blocked site data', () => {
  it('starts with the default place instead of crashing or waiting for ever', () => {
    vi.stubGlobal('window', {})
    const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError')
      },
    })
    useWeatherStore.setState({ hydrated: false, location: DEFAULT_LOCATION })
    try {
      expect(() => useWeatherStore.getState().hydrateFromStorage()).not.toThrow()
      expect(useWeatherStore.getState()).toMatchObject({ hydrated: true, location: { name: 'Praha' } })
    } finally {
      if (before) Object.defineProperty(globalThis, 'localStorage', before)
      else Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })
})
