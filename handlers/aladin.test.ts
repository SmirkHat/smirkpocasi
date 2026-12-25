import { afterEach, expect, it, vi } from 'vitest'
import { normalizeAladin } from '../src/api/normalizers/aladin'
import { runLegacyJson } from '../src/server/runLegacyHandler'
import { extractForecastSeries } from '../src/utils/forecastSeries'
import { buildMergedForecastDays } from '../src/utils/hourlyForecast'
import handler from './aladin'

afterEach(() => vi.unstubAllGlobals())

// Recorded for Praha on 24 December 2026 from 21:00 on. MET Norway said 275, 256 and 261°, fifteen other sources 208 to 290°.
const RECORDED = {
  forecastTimeIso: '2026-12-24 21:00:00',
  forecastLength: 3,
  weatherIconNames: [],
  parameterValues: { TEMPERATURE: [5, 5, 5], WIND_SPEED: [3.4, 3.1, 2.8], WIND_DIRECTION: [85.07996, 92.49026, 285.5] },
}

it('says where the wind comes from, now and in every hour of the forecast', async () => {
  vi.stubGlobal('fetch', async () => Response.json(RECORDED))
  const answer = (await runLegacyJson(handler as any, { lat: '50.075', lon: '14.438' })) as typeof RECORDED
  const now = Date.parse('2026-12-24T22:00:00+01:00')

  const value = normalizeAladin(answer, now)
  expect(value.windDirection).toBeCloseTo(272.5, 1)
  const series = extractForecastSeries({ id: 'aladin', weight: 5 }, value, new Set())
  const { days } = buildMergedForecastDays({ forecastSeries: [series] })
  expect(days.flatMap((day) => day.hours).map((hour) => Math.round(hour.windDirection!))).toEqual([265, 272, 106])
  expect(answer.parameterValues.WIND_SPEED).toEqual(RECORDED.parameterValues.WIND_SPEED)
})
