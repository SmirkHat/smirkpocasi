import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onFakeClock } from '../server/fakeClock.testing'
import { runLegacyJson } from '../server/runLegacyHandler'
import { MIDNIGHT, PRAHA, type World, chmiMap, chmiOpenData, upstreams } from '../server/upstreams.testing'
import HomePage from './HomePage'
import { answeredWith } from './homePage.testing'

/** The temperature in the hero, the first hour of the strip and the sentence in the footer have to come from one value. */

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

const MINUTE = 60_000
/** 10:52 in Praha. */
const NOW = MIDNIGHT + (10 * 60 + 52) * MINUTE
/** The models are 1 °C too warm all day long and expect it to get colder. */
const models = (hour: number) => 8 - 0.4 * (hour - 10)
const MEASURED = 6.6

const MAP_ONLY = 'Teplotu upřesňuje 5 stanic z okolí, nejbližší do 1 km, poslední měření 10:30.'
const WITHOUT_CLOSEST = 'Teplotu upřesňují 4 stanice z okolí, nejbližší 3 km, poslední měření 10:30.'
const OPEN_DATA_ONLY = 'Teplotu upřesňuje 1 stanice z okolí, vzdálená do 1 km, poslední měření 10:20.'
const NOTHING = 'Teplota je jen z předpovědních modelů, čerstvé měření z okolí chybí.'

const freshMap = chmiMap(NOW, 22, MEASURED)
/** The closest thermometer stands in the sun, 5 °C above the four behind it. */
const mapWithSunnyStation = async (element: string) => {
  const file = await freshMap(element).json()
  if (element === 'T') file.features[0].properties.value = String(MEASURED + 5).replace('.', ',')
  return Response.json(file)
}
const freshOpenData = () => chmiOpenData(NOW, 32, MEASURED)
const html = () => new Response('<!doctype html><title>Údržba</title>', { headers: { 'Content-Type': 'text/html' } })
const down = () => new Response('', { status: 502 })
const silence = () => new Promise<Response>(() => undefined)

async function pageWith(world: Partial<World>) {
  vi.useFakeTimers({ now: NOW })
  vi.stubGlobal('fetch', upstreams({ now: NOW, temperature: models, ...world }))
  vi.resetModules()
  const { default: handler } = await import('../../handlers/home')
  const { value: bundle } = await onFakeClock(runLegacyJson(handler as any, { ...PRAHA, view: 'compact' }) as Promise<any>)
  home.current = answeredWith(bundle)
  const page = renderToString(<HomePage />).replaceAll('<!-- -->', '')
  return {
    temperature: bundle.consensus.consensus.temperature as number,
    hero: page.match(/sr-only">Teď <\/span>(−?\d+)°/)?.[1] ?? page.match(/>(−?\d+)°<\/p>/)?.[1],
    strip: page.match(/aria-valuetext="Dnes 10:00, (−?\d+)°/)?.[1],
    firstHour: bundle.forecast.hours.temperature[bundle.forecast.hours.time.indexOf(MIDNIGHT + 10 * 60 * MINUTE)] as number,
    note: page.match(/<p>(Teplot[^<]*)<\/p>/)?.[1],
    page,
  }
}

afterEach(() => vi.useRealTimers())

describe('the current temperature on the page', () => {
  it.each<[string, Partial<World>, string]>([
    ['the station map works', { chmiMap: freshMap, chmiOpenData: freshOpenData }, MAP_ONLY],
    ['the map works and the open data are down', { chmiMap: freshMap, chmiOpenData: down }, MAP_ONLY],
    ['the closest station is broken', { chmiMap: mapWithSunnyStation, chmiOpenData: freshOpenData }, WITHOUT_CLOSEST],
    ['the map is down', { chmiMap: down, chmiOpenData: freshOpenData }, OPEN_DATA_ONLY],
    ['the map answers with a web page', { chmiMap: html, chmiOpenData: freshOpenData }, OPEN_DATA_ONLY],
    ['the map answers with readings from the morning', { chmiMap: chmiMap(NOW, 300, 1), chmiOpenData: freshOpenData }, OPEN_DATA_ONLY],
    ['the map stopped an hour ago', { chmiMap: chmiMap(NOW, 72, 4), chmiOpenData: freshOpenData }, OPEN_DATA_ONLY],
    ['the map never answers', { chmiMap: silence, chmiOpenData: freshOpenData }, OPEN_DATA_ONLY],
    ['ČHMÚ is down', { chmiMap: down, chmiOpenData: down }, NOTHING],
    ['only readings from the morning exist', { chmiMap: chmiMap(NOW, 300, 1), chmiOpenData: down }, NOTHING],
  ])('comes from one value when %s', async (_name, world, note) => {
    const shown = await pageWith(world)
    expect(shown.note).toBe(note)
    if (note === NOTHING) expect(shown.temperature).toBeCloseTo(models(10 + 52 / 60), 1)
    else {
      expect(shown.temperature).toBeLessThan(7.2)
      expect(shown.temperature).toBeGreaterThan(MEASURED - 0.4)
    }
    expect(shown.firstHour).toBeCloseTo(shown.temperature, 5)
    expect(shown.hero).toBe(String(Math.round(shown.temperature)))
    expect(shown.strip).toBe(shown.hero)
  })
})
