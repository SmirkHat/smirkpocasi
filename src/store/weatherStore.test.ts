import { beforeEach, describe, expect, it } from 'vitest'
import { useWeatherStore } from './weatherStore'

const [praha, brno, lipa] = ['Praha', 'Brno', 'Lípa (okres Zlín)'].map((name, index) => ({ name, lat: 49 + index, lon: 14 }))
const order = [praha, brno, lipa]
const store = useWeatherStore.getState
const names = () => store().favorites.map((place) => place.name)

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
