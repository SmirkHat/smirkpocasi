import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runLegacyJson } from '../server/runLegacyHandler'
import { MIDNIGHT, PRAHA, hourAt, upstreams } from '../server/upstreams.testing'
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

/** 10:20 in Praha. */
const NOW = MIDNIGHT + (10 * 60 + 20) * 60_000
const RAIN_MM = 2

async function answerWithRainAt(rainHour: number) {
  const asked = new Set<string>()
  const answer = upstreams({ now: NOW, rainHour })
  // Never restored: a build that is still completing in the background must not reach the real sources.
  vi.stubGlobal('fetch', (input: string | URL) => {
    asked.add(new URL(String(input)).hostname)
    return answer(input)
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
      expect(shown.rainyHours).toEqual([[hourAt(rainHour).toISOString(), RAIN_MM.toFixed(6)]])
      expect(shown.strip).toEqual([hourAt(rainHour).toISOString()])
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
