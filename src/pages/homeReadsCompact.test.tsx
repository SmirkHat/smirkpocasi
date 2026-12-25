import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { compactHomeBundle } from '../utils/compactHome'
import HomePage from './HomePage'

const home = vi.hoisted(() => ({ current: null as any }))
vi.mock('../hooks/useHomeBundle', () => ({ useHomeBundle: () => home.current }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }) => children,
  ClientOnly: ({ fallback }) => fallback,
  useNavigate: () => () => undefined,
  useRouterState: () => '/',
  useLocation: () => ({ pathname: '/' }),
}))
// Everything that opens on a tap starts open, so its contents are read as well.
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  const useState = (initial) => react.useState(initial === false ? true : initial)
  return { ...react, useState }
})

const NOW = Date.parse('2026-12-25T10:10:00Z')
const hours = Array.from({ length: 48 }, (_, hour) => new Date(NOW - 10 * 60_000 + hour * 3_600_000 + 3_600_000).toISOString().slice(0, 16))
const every = <T,>(value: T) => hours.map(() => value)
const hourly = { time: hours, temperature_2m: every(3), precipitation: every(1), precipitation_probability: every(70), weathercode: every(61) }

function fullBundle() {
  return {
    weather: {
      timezone: 'Europe/Prague',
      utc_offset_seconds: 3600,
      current: { temperature_2m: 3 },
      daily: { time: ['2026-12-25'], sunrise: ['2026-12-25T08:00'], sunset: ['2026-12-25T16:04'], uv_index_max: [1] },
      hourly,
      hourly_units: { temperature_2m: '°C' },
    },
    warnings: [{ id: 'a', event: 'Náledí', severity: 'Moderate', areas: ['Praha'], onset: '2026-12-25T03:00:00+01:00' }],
    warningsAttribution: 'ČHMÚ',
    aqi: { label: 'Velmi dobrá až dobrá', aqi: 16, pm25: 7, pm10: 9 },
    consensus: {
      consensus: { temperature: 3, weatherCode: 61, windSpeed: 10, windDirection: 270 },
      sources: [{ id: 'arome', name: 'AROME', status: 'ok', type: 'forecast', weight: 6 }],
      divergence: 1,
      confidence: 'high',
      currentRain: { state: 'raining', observedMm60: 1 },
      forecastSeries: [{ id: 'arome', name: 'AROME', weight: 6, kind: 'openmeteo', data: hourly }],
      fieldSources: { temperature: [{ id: 'arome', name: 'AROME', value: 3 }] },
      temperatureMeasurement: { stations: 6, nearestKm: 1.2, newestAt: '2026-12-25T09:50:00Z' },
      precipitationGroups: { models: 1 },
      observationBlend: { temperature: { value: 9, weight: 1, shift: 6, stations: 1 } },
      updatedAt: new Date(NOW).toISOString(),
      aladin: { forecastTimeIso: '2026-12-25 10:00:00', parameterValues: { TEMPERATURE: every(3) } },
    },
    radarRain: { observedAt: new Date(NOW).toISOString(), steps: Array(12).fill({ logOdds: 0, mmPerHour: 4 }) },
    fallenRain: { until: '2026-12-25T09:00:00.000Z', hourlyMm: Array(24).fill(0.39) },
    mountains: {
      avalanche: { region: 'Krkonoše', url: 'https://www.horskasluzba.cz/', level: 2, publishedAt: '2026-12-25T07:30:00+01:00', validUntil: '2026-12-26T07:30:00+01:00', text: 'Text' },
      sun: { name: 'Churáňov', where: 'na Churáňově', elevation: 1118, distanceKm: 30, temperature: 3, measuredAt: new Date(NOW).toISOString(), safeUntil: null },
      snow: { measuredAt: '2026-12-25T06:00:00.000Z', safeUntil: null, isHere: true, stations: [{ name: 'Churáňov', where: 'na Churáňově', elevation: 1118, distanceKm: 1, cm: 30, change: 8 }] },
    },
    normalMaxima: Array(12).fill(9),
    writtenForecast: [{ place: 'pro Prahu', from: '2026-12-25T06:00:00Z', to: '2026-12-25T23:00:00Z', issuedAt: '2026-12-24T16:08:29Z', headline: 'Na Boží hod teplo', text: 'Oblačno.' }],
    yesterday: { date: '2026-12-24', station: 'Praha Ruzyně', temperature: { forecast: 6.2, measured: 6.8 }, rain: { forecast: null, measured: null } },
    river: {
      name: 'Železný Brod',
      river: 'Jizera',
      height: 129,
      time: '2026-12-25T09:50:00Z',
      floodLevel: 0,
      spa1: 220,
      forecast: { issuedAt: '2026-12-24T12:00:00Z', peak: { t: '2026-12-26T08:00:00Z', v: 230 }, floodLevel: 1 },
    },
    updatedAt: new Date(NOW).toISOString(),
  }
}

/** Reads like `compact`, but notes every field that only `full` has. */
function watched(compact, full, path: string, missed: Set<string>) {
  if (compact === null || typeof compact !== 'object') return compact
  return new Proxy(compact, {
    get(target, key) {
      if (typeof key !== 'string') return Reflect.get(target, key)
      if (!(key in target) && full?.[key] !== undefined) missed.add(`${path}.${key}`)
      return Object.hasOwn(target, key) ? watched(target[key], full?.[key], `${path}.${key}`, missed) : Reflect.get(target, key)
    },
  })
}

function readOnlyInFull(read: (bundle: any) => void) {
  const missed = new Set<string>()
  const full = fullBundle()
  read(watched(JSON.parse(JSON.stringify(compactHomeBundle(full))), full, 'bundle', missed))
  return [...missed]
}

afterEach(() => vi.useRealTimers())

it('notices a read of something the compact answer leaves out', () => {
  expect(readOnlyInFull((bundle) => bundle.consensus.fieldSources)).toEqual(['bundle.consensus.fieldSources'])
  expect(readOnlyInFull((bundle) => bundle.consensus.aladin)).toEqual(['bundle.consensus.aladin'])
})

function draw(bundle) {
  vi.useFakeTimers({ now: NOW })
  home.current = {
    weather: bundle.weather,
    weatherUpdatedAt: bundle.updatedAt,
    warnings: bundle.warnings,
    warningsAttribution: bundle.warningsAttribution,
    aqi: bundle.aqi,
    consensus: bundle.consensus,
    forecast: bundle.forecast,
    radarRain: bundle.radarRain,
    fallenRain: bundle.fallenRain,
    mountains: bundle.mountains,
    normalMaxima: bundle.normalMaxima,
    writtenForecast: bundle.writtenForecast,
    yesterday: bundle.yesterday,
    river: bundle.river,
    updatedAt: bundle.updatedAt,
    loading: false,
    error: null,
    offline: false,
    clientMeta: null,
  }
  // The compact answer rounds to six decimals, which only moves a bar by a millionth of its length.
  return renderToString(<HomePage />).replace(/\d+\.\d{3,}/g, (number) => Number(number).toFixed(2))
}

it('draws the home page from the compact answer alone', () => {
  let html = ''
  const missed = readOnlyInFull((bundle) => {
    html = draw(bundle)
  })
  for (const part of ['Náledí', 'Prší', 'Právě teď podrobně', 'Srážky za posledních 24 hodin', 'asi 9,4 mm', 'Srážky v nejbližší době', 'Velmi dobrá', 'AROME', 'upřesňuje 6 stanic z okolí, nejbližší 1 km, poslední měření 10:50', 'Včera ve 14:00 mělo být 6° a bylo 7°.', 'možná 1.\u00a0povodňový stupeň', 'od 220 cm', 'lavinový stupeň 2']) expect(html).toContain(part)
  expect(missed).toEqual([])
})

it('draws the same page from the full answer, with what stations measure in the first hours', () => {
  const full = fullBundle()
  const { observationBlend, ...modelsOnly } = full.consensus
  const page = draw(full)
  expect(page).toBe(draw(compactHomeBundle(full)))
  expect(page).not.toBe(draw({ ...full, consensus: modelsOnly }))
})
