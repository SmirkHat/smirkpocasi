import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { ForecastDay, HourlyPoint } from '../utils/hourlyForecast'
import ForecastExplorer from './ForecastExplorer'

const MIDNIGHT = Date.parse('2026-12-24T00:00:00+01:00')

function day(precipMm: number, precipProb: number): ForecastDay {
  const hours = Array.from({ length: 24 }, (_, hour): HourlyPoint => ({
    key: String(hour),
    dayKey: '2026-12-24',
    time: new Date(MIDNIGHT + hour * 3_600_000),
    temperature: 5,
    precipMm: hour === 14 ? precipMm : 0,
    precipProb: hour === 14 ? precipProb : 5,
    weatherCode: 3,
    windSpeed: null,
    windDirection: null,
    sources: [],
    calculations: () => null as never,
  }))
  return { key: '2026-12-24', date: new Date(MIDNIGHT + 43_200_000), tempMin: 5, tempMax: 5, precipSum: precipMm, weatherCode: 3, hours }
}

/** The row of the day as a screen reader reads it. */
function row(precipMm: number, precipProb: number) {
  const html = renderToString(<ForecastExplorer days={[day(precipMm, precipProb)]} now={MIDNIGHT} timeZone="Europe/Prague" />)
  return html.replace(/<[^>]*>/g, '').replace(/\s/g, ' ')
}

it('says that the chance in the row of a day belongs to one hour', () => {
  expect(row(2, 53)).toContain('šance na srážky v jedné hodině až 53 %, srážky 2 mm')
  expect(row(0, 38)).toMatch(/šance na srážky v jedné hodině až 38 %(?!, srážky)/)
})
