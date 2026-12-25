import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { encodeForecast } from '../utils/compactHome'
import type { ForecastDay } from '../utils/hourlyForecast'
import { INSTANT_MAX_AGE_MS, withClientMeta } from '../utils/homeBundles'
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

const HOUR = 60 * 60 * 1000
const MIDNIGHT = Date.parse('2026-12-24T23:00:00Z')
/** 12:30 in Praha. */
const NOW = MIDNIGHT + 12.5 * HOUR

/** 0 °C at midnight and a degree more every hour, with rain all day long. */
const day = {
  key: '2026-12-25',
  date: new Date(MIDNIGHT),
  tempMin: 0,
  tempMax: 23,
  precipSum: 24,
  weatherCode: 61,
  hours: Array.from({ length: 24 }, (_, hour) => ({ time: new Date(MIDNIGHT + hour * HOUR), temperature: hour, precipMm: 1, precipProb: 90, windSpeed: 5, windDirection: 0, weatherCode: 61 })),
} as unknown as ForecastDay

/** Made at 10:05, when 33 °C were measured in the rain and a warning was out. */
const madeAt = NOW - 145 * 60_000
const saved = withClientMeta(
  {
    weather: { timezone: 'Europe/Prague', utc_offset_seconds: 3600, current: { temperature_2m: 33 }, daily: {} },
    consensus: { consensus: { temperature: 33, apparentTemperature: 32, weatherCode: 61, windSpeed: 77 }, currentRain: { state: 'raining', observedMm60: 5 } },
    warnings: [
      { id: 'a', event: 'Náledí', severity: 'Moderate', areas: ['Praha'], expires: new Date(NOW + HOUR).toISOString() },
      { id: 'b', event: 'Silný vítr', severity: 'Moderate', areas: ['Praha'], expires: new Date(NOW - HOUR).toISOString() },
    ],
    aqi: { label: 'Velmi dobrá', aqi: 16 },
    radarRain: { observedAt: new Date(NOW - 60_000).toISOString(), steps: Array(12).fill({ logOdds: 5, mmPerHour: 9 }) },
    forecast: encodeForecast([day]),
    updatedAt: new Date(madeAt).toISOString(),
  },
  undefined,
  madeAt,
)

function page(state: object) {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  home.current = state
  return renderToString(<HomePage />).replaceAll('<!-- -->', '')
}

/** `useHomeBundle` calls an answer offline once a request has failed and it is five minutes old. */
function pageAfterFailure(ageMs: number) {
  const at = NOW - ageMs
  const bundle = withClientMeta({ ...saved, updatedAt: new Date(at).toISOString() }, undefined, at)
  return page(answeredWith(bundle, ageMs >= INSTANT_MAX_AGE_MS ? 'offline' : 'ready'))
}

afterEach(() => vi.useRealTimers())

it('shows the forecast for this moment without a connection, not what was measured hours ago', () => {
  const html = pageAfterFailure(145 * 60_000)
  expect(html).toMatch(/">Teď <\/span>13°/)
  expect(html).toContain('Předpověď z 10:05')
  expect(html).toContain('Podrobnosti z 10:05')
  for (const old of ['33°', '32°', 'pocitově', 'Silný vítr', 'Prší', 'naměřeno', 'Právě teď podrobně']) expect(html).not.toContain(old)
  expect(html).toContain('Náledí')
})

it('leaves an answer from the last minutes as it is when the connection drops', () => {
  const html = pageAfterFailure(4 * 60_000)
  expect(html).toMatch(/">Teď <\/span>33°/)
  expect(html).not.toContain('Předpověď z')
  expect(html).toContain('Právě teď podrobně')
})

it('bridges the wait for a new answer with the same forecast, and says so', () => {
  const at = NOW - 145 * 60_000
  const html = page(answeredWith(withClientMeta({ ...saved, updatedAt: new Date(at).toISOString() }, undefined, at), 'older'))
  expect(html).toMatch(/">Teď <\/span>13°/)
  expect(html).toContain('Předpověď z 10:05, načítá se novější')
  // The details are the measurements of back then. Their places wait empty.
  for (const old of ['33°', '77 km/h', 'Prší', 'nepodařilo']) expect(html).not.toContain(old)
})
