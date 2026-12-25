import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useHydro } from './useHydro'
import { useMarine } from './useMarine'

const MINUTE = 60 * 1000
const PRAHA = { lat: 50.0755, lon: 14.4378 }
const BRNO = { lat: 49.195, lon: 16.607 }

const storage: Record<string, string> = {}

function store(ageMs: number) {
  const updatedAt = new Date(Date.now() - ageMs).toISOString()
  const key = '50.08,14.44'
  storage['smirkpocasi:last-hydro:all'] = JSON.stringify({ key, payload: { profiles: [{ id: 1, name: 'Chuchle' }], updatedAt } })
  storage['smirkpocasi:last-marine:all'] = JSON.stringify({ key, payload: { spots: [{ id: 2, name: 'Štětín' }], updatedAt } })
}

/** What a page shows with its very first render. */
function firstRender(location: typeof PRAHA | null) {
  let seen: any
  function Page() {
    const hydro = useHydro(location), marine = useMarine(location)
    seen = { river: hydro.data?.profiles[0]?.name, sea: marine.data?.spots[0]?.name, loading: [hydro.loading, marine.loading] }
    return null
  }
  renderToString(<Page />)
  return seen
}

beforeEach(() => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage[key] ?? null })
})
afterEach(() => vi.unstubAllGlobals())

describe('rivers and seas another page has loaded a while ago', () => {
  it('are there with the first render', () => {
    store(9 * MINUTE)
    expect(firstRender(PRAHA)).toEqual({ river: 'Chuchle', sea: 'Štětín', loading: [false, false] })
  })

  it('stand in for new ones for half a day, and never for another place', () => {
    const nothing = { river: undefined, sea: undefined, loading: [true, true] }
    expect(firstRender(BRNO)).toEqual(nothing)
    store(11 * 60 * MINUTE)
    expect(firstRender(PRAHA)).toMatchObject({ river: 'Chuchle', sea: 'Štětín' })
    store(13 * 60 * MINUTE)
    expect(firstRender(PRAHA)).toEqual(nothing)
  })

  it('wait for the place, so that the first render matches the one of the server', () => {
    store(MINUTE)
    expect(firstRender(null)).toEqual({ river: undefined, sea: undefined, loading: [true, true] })
  })
})
