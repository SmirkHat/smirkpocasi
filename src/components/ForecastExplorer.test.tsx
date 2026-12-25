import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ForecastDay, HourlyPoint } from '../utils/hourlyForecast'
import { temperatureColor } from '../utils/temperatureColor'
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

const HOUR = 3_600_000
const FIRST = Date.parse('2026-06-10T00:00:00+02:00')
const EMPTY = { method: 'weighted-mean' as const, result: null, inputs: [] }

function week(extremes: Array<[number, number]>) {
  const days = extremes.map(([tempMin, tempMax], day): ForecastDay => {
    const start = FIRST + day * 24 * HOUR
    const hours = Array.from({ length: 24 }, (_, index): HourlyPoint => ({
      key: `${day}-${index}`, dayKey: String(day), time: new Date(start + index * HOUR), temperature: index < 12 ? tempMin : tempMax,
      precipMm: 0, precipProb: 0, weatherCode: 0, windSpeed: null, windDirection: null, sources: [],
      calculations: () => ({ temperature: EMPTY, precipMm: EMPTY, precipProb: EMPTY, windSpeed: EMPTY, windDirection: EMPTY }),
    }))
    return { key: String(day), date: new Date(start), tempMin, tempMax, precipSum: 0, weatherCode: 0, hours }
  })
  return renderToStaticMarkup(<ForecastExplorer days={days} now={FIRST} timeZone="Europe/Prague" />)
}

const bars = (markup: string) => [...markup.matchAll(/background-image:linear-gradient\(90deg, ([^"]+)\)"/g)].map(([, stops]) => stops)

describe('the temperature bars of the week', () => {
  it('give a temperature the same colour whatever the rest of the week is like', () => {
    const [warmWeek] = bars(week([[14, 22], [15, 24]]))
    const [coldWeek] = bars(week([[14, 22], [-12, -3]]))
    expect(warmWeek).toBe(coldWeek)
    expect(warmWeek.startsWith(`${temperatureColor(14)} 0%`)).toBe(true)
    expect(warmWeek.endsWith(`${temperatureColor(22)} 100%`)).toBe(true)
  })

  it('are there for every day at every width', () => {
    const markup = week([[14, 22], [15, 24], [9, 9]])
    expect(bars(markup)).toHaveLength(3)
    expect(markup).not.toMatch(/class="hidden[^"]*rounded-full/)
  })
})
