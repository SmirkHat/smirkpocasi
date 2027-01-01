import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { onFakeClock } from '../server/fakeClock.testing'
import { runLegacyJson } from '../server/runLegacyHandler'
import { MIDNIGHT, PRAHA, type World, hourAt, upstreams } from '../server/upstreams.testing'
import { decodeForecast, mergeBundleForecast } from '../utils/compactHome'
import { dayOutlook, dayRainTotal } from '../utils/dayOutlook'
import { DEFAULT_TIME_ZONE, type ForecastDay, daysFromToday } from '../utils/hourlyForecast'
import { formatClock } from '../utils/formatters'
import { rainNowcast } from '../utils/rainNowcast'
import { hourlyRainSteps, isWet, isWetHour, rainOutlook, upcomingHours } from '../utils/rainOutlook'
import HomePage from './HomePage'
import { answeredWith } from './homePage.testing'

/**
 * Rain that falls in one hour has to stay in that hour from the sources to the page. Each source stamps it in its
 * own way, and a shift that gets lost or applied twice throws no error: it only moves the rain.
 */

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

/** 10:20:30 in Praha: the radar picture of 10:20 is out. */
const NOW = MIDNIGHT + (10 * 60 + 20.5) * 60_000
const RAIN_MM = 2

async function answerWithRainAt(rainHour: number, world: Partial<World> = {}) {
  const asked = new Set<string>()
  const answer = upstreams({ now: NOW, rainHour, ...world })
  // Never restored: a build that is still completing in the background must not reach the real sources.
  vi.stubGlobal('fetch', (input: string | URL) => {
    asked.add(new URL(String(input)).hostname)
    return answer(input)
  })
  vi.resetModules()
  const { default: handler } = await import('../../handlers/home')
  const ask = async (view: string) => (await onFakeClock(runLegacyJson(handler as any, { ...PRAHA, view }) as Promise<any>)).value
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
  vi.useFakeTimers({ now: NOW })
})

describe('rain in one hour, from the sources to the page', () => {
  it.each([
    { rainHour: 14, day: 0, sentence: /slabý déšť.*14:00.*asi 2 mm/i, part: 'odpoledne' },
    { rainHour: 23, day: 0, sentence: /slabý déšť.*23:00.*asi 2 mm/i, part: 'večer' },
    { rainHour: 24, day: 1, sentence: /v noci.*0:00.*slabý déšť.*asi 2 mm|slabý déšť.*v noci.*0:00.*asi 2 mm/i, part: 'v noci' },
  ])('stays at $rainHour:00 and in its day', async ({ rainHour, day, sentence, part }) => {
    const { compact, full } = await answerWithRainAt(rainHour)

    for (const days of [decodeForecast(compact.forecast), mergeBundleForecast(full).days]) {
      const shown = readings(days)
      expect(shown.rainyHours).toEqual([[hourAt(rainHour).toISOString(), RAIN_MM.toFixed(6)]])
      expect(shown.strip).toEqual([hourAt(rainHour).toISOString()])
      expect(shown.sentence).toMatch(sentence)
      expect(shown.days).toHaveLength(7)
      expect(shown.dayTotals).toEqual(shown.days.map((_, index) => (index === day ? RAIN_MM : 0).toFixed(6)))
      expect(shown.rainPart.findIndex(Boolean)).toBe(day)
      expect(shown.rainPart[day]).toBe(part)
    }

    for (const bundle of [compact, full]) {
      home.current = answeredWith({ ...bundle, warnings: [] })
      const html = renderToString(<HomePage />)
      expect(html).toMatch(sentence)
      expect(html).toContain(day === 0 ? 'Srážky dnes</span></dt><dd class="flex grow flex-col"><span class="text-lg font-semibold tabular-nums">2,0 mm' : 'tabular-nums">0,0 mm')
    }
  })
})

describe('rain within the next two hours, with the radar', () => {
  it.each([
    { name: 'now', rainHour: 10, arrivesIn: -20, state: 'raining', icon: 'Slabý déšť', sentence: /^Prší.*11:00\./, bars: ['10:20', '10:50'] },
    { name: 'in 40 minutes', rainHour: 11, arrivesIn: 40, state: 'not-raining', icon: 'Zataženo', sentence: /^Kolem 11:00 začne (nejspíš )?pršet, přestat by mělo kolem 12:00\./, bars: ['11:00', '11:50'] },
    { name: 'in 100 minutes', rainHour: 12, arrivesIn: 100, state: 'not-raining', icon: 'Zataženo', sentence: /^V příštích dvou hodinách může začít pršet, přestat by mělo kolem 13:00\./, bars: ['12:00', '12:10'] },
  ])('tells one story when it rains $name', async ({ rainHour, arrivesIn, state, icon, sentence, bars }) => {
    const { compact, full } = await answerWithRainAt(rainHour, { rainArrivesIn: arrivesIn })
    expect(compact.radarRain.steps).toHaveLength(12)

    for (const bundle of [compact, full]) {
      const days = bundle.forecast ? decodeForecast(bundle.forecast) : mergeBundleForecast(bundle).days
      const { strip, rainyHours, days: shownDays } = readings(days)
      expect(rainyHours).toHaveLength(1)
      expect(strip).toEqual([hourAt(rainHour).toISOString()])

      const wet = rainNowcast(bundle.radarRain, shownDays.flatMap((day) => day.hours), NOW).filter(isWet)
      expect([wet[0], wet.at(-1)].map((step) => formatClock(step!.time, DEFAULT_TIME_ZONE))).toEqual(bars)

      expect(bundle.consensus.currentRain.state).toBe(state)
      home.current = answeredWith({ ...bundle, warnings: [] })
      const html = renderToString(<HomePage />).replaceAll('<!-- -->', '')
      const texts = [...html.matchAll(/>([^<>]+)</g)].map(([, text]) => text)
      expect(texts.find((text) => sentence.test(text)), texts.filter((text) => /pršet|Prší|deště/.test(text)).join(' | ')).toBeDefined()
      expect(texts).toContain(icon)
      expect(texts).toContain('mm/h, radar ČHMÚ a modely')
      expect(html).not.toContain('Aladin')
    }
  })
})
