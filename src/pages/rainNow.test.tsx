import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { onFakeClock } from '../server/fakeClock.testing'
import { runLegacyJson } from '../server/runLegacyHandler'
import { MIDNIGHT, PRAHA, upstreams } from '../server/upstreams.testing'
import HomePage from './HomePage'
import { answeredWith } from './homePage.testing'

const home = vi.hoisted(() => ({ current: null as any }))
vi.mock('../hooks/useHomeBundle', () => ({ useHomeBundle: () => home.current }))
vi.mock('../store/weatherStore', async (original) => ({
  ...(await original<object>()),
  useWeatherStore: (select) => select({ location: { name: 'Praha', lat: 50.0755, lon: 14.4378 }, hydrated: true, locating: false, favorites: [] }),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }) => children,
  ClientOnly: ({ fallback }) => fallback,
  useNavigate: () => () => undefined,
  useRouterState: () => '/',
  useLocation: () => ({ pathname: '/' }),
}))

/** 10:52 in Praha. */
const NOW = MIDNIGHT + (10 * 60 + 52) * 60_000

const rainToday = (amount: string) => new RegExp(`Srážky dnes</span></dt><dd[^>]*><span[^>]*>${amount}<`)

afterEach(() => vi.useRealTimers())

/** What visitors get while the radar shows rain and every model promises the same chance of it. */
async function answersWith(promised: number, wetRadar = true) {
  vi.useFakeTimers({ now: NOW })
  vi.stubGlobal('fetch', upstreams({ now: NOW, wetRadar, chance: () => promised }))
  vi.resetModules()
  const { default: handler } = await import('../../handlers/home')
  const ask = async (view: string) => (await onFakeClock(runLegacyJson(handler as any, { ...PRAHA, view }) as Promise<any>)).value
  return [await ask('compact'), await ask('full')].map((bundle) => {
    home.current = answeredWith(bundle)
    const { currentRain, consensus } = bundle.consensus
    return { state: currentRain.state, chance: consensus.precipitationProbability, code: consensus.weatherCode, page: renderToString(<HomePage />) }
  })
}

// The page promises less than its sources, because they promise too much. 50 % from every model becomes 29 %.
it('compares the chance with 40 % on the scale the page shows', async () => {
  for (const { state, chance, code, page } of await answersWith(50)) {
    expect(chance).toBeLessThan(40)
    expect({ state, code }).toEqual({ state: 'maybe-raining', code: 3 })
    expect(page).not.toContain('Prší')
    // Possible rain must not stand next to a flat zero.
    expect(page).toMatch(rainToday('pod 0,1 mm'))
  }
  for (const { state, chance, code, page } of await answersWith(70)) {
    expect(chance).toBeGreaterThan(40)
    expect({ state, code }).toEqual({ state: 'raining', code: 61 })
    expect(page).toContain('Prší')
    // The models give no millimetre here, and nobody measured one.
    expect(page).toMatch(rainToday('pod 0,1 mm'))
  }
})

it('believes a dry radar whatever the models promise', async () => {
  for (const { state, code } of await answersWith(95, false)) expect({ state, code }).toEqual({ state: 'not-raining', code: 3 })
})
