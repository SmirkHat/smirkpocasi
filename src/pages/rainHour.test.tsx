import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runLegacyJson } from '../server/runLegacyHandler'
import { decodeForecast, mergeBundleForecast } from '../utils/compactHome'
import { dayOutlook, dayRainTotal } from '../utils/dayOutlook'
import { DEFAULT_TIME_ZONE, type ForecastDay, daysFromToday } from '../utils/hourlyForecast'
import { hourlyRainSteps, isWetHour, rainOutlook, upcomingHours } from '../utils/rainOutlook'
import HomePage from './HomePage'

/**
 * Rain that falls in one hour has to stay in that hour from the sources to the page. Each source stamps it in its
 * own way, and a shift that gets lost or applied twice throws no error: it only moves the rain.
 */

const home = vi.hoisted(() => ({ current: null as any }))
vi.mock('../hooks/useHomeBundle', () => ({ useHomeBundle: () => home.current }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }) => children,
  ClientOnly: ({ fallback }) => fallback,
  useNavigate: () => () => undefined,
  useRouterState: () => '/',
  useLocation: () => ({ pathname: '/' }),
}))

const HOUR = 3_600_000
/** Friday 25 December 2026 in Praha, 0:00 and 10:20. */
const MIDNIGHT = Date.parse('2026-12-24T23:00:00Z')
const NOW = MIDNIGHT + 10 * HOUR + 20 * 60_000
const PRAHA = { lat: '50.075', lon: '14.438' }
const RAIN_MM = 2

const at = (hour: number) => new Date(MIDNIGHT + hour * HOUR)
const pragueTime = (hour: number) => at(hour + 1).toISOString().slice(0, 16)

/** Rain, its chance and its code are stamped with the end of their hour. */
function openMeteo(url: URL, rainHour: number) {
  const hours = Array.from({ length: Number(url.searchParams.get('forecast_days')) * 24 }, (_, hour) => hour)
  const value = (field: string, stamp: number) => {
    const raining = stamp === rainHour + 1
    if (field === 'precipitation') return raining ? RAIN_MM : 0
    if (field === 'precipitation_probability') return raining ? 90 : 0
    if (field === 'weather_code' || field === 'weathercode') return raining ? 61 : 3
    return field === 'pressure_msl' ? 1015 : 5
  }
  const fields = (name: string) => url.searchParams.get(name)?.split(',') ?? []
  const days = hours.filter((hour) => hour % 24 === 0)
  return {
    timezone: 'Europe/Prague',
    utc_offset_seconds: 3600,
    elevation: 200,
    ...(url.searchParams.has('current') && {
      current: { time: pragueTime(10), interval: 900, ...Object.fromEntries(fields('current').map((field) => [field, value(field, 10)])) },
    }),
    hourly: { time: hours.map(pragueTime), ...Object.fromEntries(fields('hourly').map((field) => [field, hours.map((hour) => value(field, hour))])) },
    daily: { time: days.map((hour) => pragueTime(hour).slice(0, 10)), ...Object.fromEntries(fields('daily').map((field) => [field, days.map(() => null)])) },
  }
}

/** Rain comes two hours late, everything else on time. */
function aladin(rainHour: number) {
  const hours = Array.from({ length: 54 }, (_, hour) => hour)
  return {
    forecastTimeIso: '2026-12-25 07:00:00',
    forecastLength: hours.length,
    weatherIconNames: [],
    parameterValues: {
      TEMPERATURE: hours.map(() => 5),
      WIND_SPEED: hours.map(() => 2),
      WIND_DIRECTION: hours.map(() => 270),
      PRECIPITATION_TOTAL: [...hours, 54].map((hour) => (7 + hour === rainHour + 2 ? RAIN_MM : 0)),
    },
  }
}

/** Rain is stamped with the start of its hour. */
function yr(rainHour: number) {
  const timeseries = Array.from({ length: 48 }, (_, index) => 10 + index).map((hour) => ({
    time: at(hour).toISOString(),
    data: {
      instant: { details: { air_temperature: 5, wind_speed: 2, wind_from_direction: 270 } },
      next_1_hours: {
        summary: { symbol_code: hour === rainHour ? 'rain' : 'cloudy' },
        details: { precipitation_amount: hour === rainHour ? RAIN_MM : 0 },
      },
    },
  }))
  return { properties: { timeseries } }
}

async function answerWithRainAt(rainHour: number) {
  const asked = new Set<string>()
  // Never restored: a build that is still completing in the background must not reach the real sources.
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input))
    asked.add(url.hostname)
    if (url.pathname.includes('air-quality')) return new Response('', { status: 404 })
    if (/^(ensemble-)?api\.open-meteo\.com$/.test(url.hostname)) return Response.json(openMeteo(url, rainHour))
    if (url.hostname === 'aladinonline.oblacno.cz') return Response.json(aladin(rainHour))
    if (url.hostname === 'api.met.no') return Response.json(yr(rainHour))
    return new Response('', { status: 404 })
  })
  vi.resetModules()
  const { default: handler } = await import('../../handlers/home')
  const ask = (view: string) => runLegacyJson(handler as any, { ...PRAHA, view }) as Promise<any>
  const [compact, full] = [await ask('compact'), await ask('full')]
  expect([...asked]).toEqual(expect.arrayContaining(['api.open-meteo.com', 'ensemble-api.open-meteo.com', 'aladinonline.oblacno.cz', 'api.met.no']))
  return { compact, full }
}

function readings(allDays: ForecastDay[]) {
  const days = daysFromToday(allDays, DEFAULT_TIME_ZONE, NOW)
  const hours = days.flatMap((day) => day.hours)
  return {
    days,
    rainyHours: hours.filter((hour) => hour.precipMm !== 0).map((hour) => [hour.time.toISOString(), hour.precipMm!.toFixed(6)]),
    strip: upcomingHours(hours, NOW).filter(isWetHour).map((hour) => hour.time.toISOString()),
    sentence: rainOutlook({ steps: hourlyRainSteps(hours), now: NOW })?.text,
    dayTotals: days.map((day) => dayRainTotal(day, NOW)!.total.toFixed(6)),
    rainPart: days.map((day) => dayOutlook(day, NOW, DEFAULT_TIME_ZONE).rainPart),
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
})

describe('rain in one hour, from the sources to the page', () => {
  it.each([
    { rainHour: 14, day: 0, sentence: 'Slabý déšť kolem 14:00, asi 2 mm.', part: 'odpoledne' },
    { rainHour: 23, day: 0, sentence: 'Slabý déšť kolem 23:00, asi 2 mm.', part: 'večer' },
    { rainHour: 24, day: 1, sentence: 'Slabý déšť v noci kolem 0:00, asi 2 mm.', part: 'v noci' },
  ])('stays at $rainHour:00 and in its day', async ({ rainHour, day, sentence, part }) => {
    const { compact, full } = await answerWithRainAt(rainHour)

    for (const days of [decodeForecast(compact.forecast), mergeBundleForecast(full).days]) {
      const shown = readings(days)
      expect(shown.rainyHours).toEqual([[at(rainHour).toISOString(), RAIN_MM.toFixed(6)]])
      expect(shown.strip).toEqual([at(rainHour).toISOString()])
      expect(shown.sentence).toBe(sentence)
      expect(shown.days).toHaveLength(7)
      expect(shown.dayTotals).toEqual(shown.days.map((_, index) => (index === day ? RAIN_MM : 0).toFixed(6)))
      expect(shown.rainPart.findIndex(Boolean)).toBe(day)
      expect(shown.rainPart[day]).toBe(part)
    }

    for (const bundle of [compact, full]) {
      home.current = { ...bundle, warnings: [], loading: false, error: null, offline: false }
      const html = renderToString(<HomePage />)
      expect(html).toContain(sentence)
      expect(html).toContain(day === 0 ? 'Srážky dnes</dt><dd class="mt-0.5"><span class="text-lg font-semibold tabular-nums">2,0 mm' : 'tabular-nums">0,0 mm')
    }
  }, 30_000)
})
