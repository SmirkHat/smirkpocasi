import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { blankDays } from '../utils/blankDays'
import type { ForecastDay, HourlyPoint } from '../utils/hourlyForecast'
import { temperatureColor } from '../utils/temperatureColor'
import ForecastExplorer, { HourlyComparison } from './ForecastExplorer'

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

it('opens a day of which nothing is known yet, also with the sources shown', () => {
  const days = blankDays(MIDNIGHT, 'Europe/Prague')
  expect(days).toHaveLength(7)
  for (const hour of days[0].hours) expect(hour.calculations().temperature.inputs).toEqual([])
})

const HOUR = 3_600_000
const FIRST = Date.parse('2026-06-10T00:00:00+02:00')
const EMPTY = { method: 'weighted-mean' as const, result: null, inputs: [] }

describe('hourly source comparison', () => {
  const source = { id: 'test', name: 'Test model' }
  function compare(now: number) {
    const forecast = day(0, 0)
    forecast.hours.forEach((hour, i) => {
      hour.calculations = () => ({
        temperature: EMPTY, windSpeed: EMPTY, windDirection: EMPTY, precipProb: EMPTY,
        precipMm: { ...EMPTY, inputs: [{
          source: source.id, weight: 1, value: i === 15 ? 0 : 7, included: i <= 15,
          exclusionReason: i > 15 ? 'invalid' : undefined,
        }] },
      })
    })
    return renderToStaticMarkup(
      <HourlyComparison day={forecast} tab="precip" timeZone="Europe/Prague" source={source} now={now} />,
    ).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  }

  it('uses the selected model, keeps real zeroes and distinguishes missing probabilities', () => {
    const result = compare(MIDNIGHT + 14.5 * HOUR)
    expect(result).toContain('SmirkPočasí Test model')
    expect(result).toContain('15:00 0,0 mm · 5 % 0,0 mm · —')
    expect(result).not.toContain('14:00')
    expect(result).not.toContain('16:00')
  })

  it('explains an empty horizon instead of showing earlier measurements', () => {
    expect(compare(MIDNIGHT + 16 * HOUR)).toContain('nemá tento zdroj srovnatelná data')
  })
})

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

/** The colours of each day's cells, one for every degree. */
const bars = (markup: string) => [...markup.matchAll(/<span class="flex h-full\b[^"]*"[^>]*>(.*?)<\/span><\/span>/g)].map(([, cells]) => [...cells.matchAll(/background-color:([^"]+)"/g)].map(([, color]) => color))

describe('the temperature bars of the week', () => {
  it('give a degree the same colour whatever the rest of the week is like', () => {
    const [warmWeek] = bars(week([[14, 22], [15, 24]]))
    const [coldWeek] = bars(week([[14, 22], [-12, -3]]))
    expect(warmWeek).toEqual(coldWeek)
    expect(warmWeek).toEqual([14, 15, 16, 17, 18, 19, 20, 21, 22].map(temperatureColor))
  })

  it('are there for every day, one with a single temperature too', () => {
    expect(bars(week([[14, 22], [15, 24], [9, 9]])).map((cells) => cells.length)).toEqual([9, 10, 1])
  })

  it('carry a dot at the temperature of this moment, today and only where it leaves some of the bar in sight', () => {
    const dots = (markup: string) => [...markup.matchAll(/style="left:([\d.]+)%"/g)].map(([, left]) => Number(left))
    expect(dots(week([[14, 22], [15, 24]]))).toEqual([4.55])
    expect(dots(week([[14, 16], [15, 24]]))).toEqual([])
  })

  it('stay within the row', () => {
    const boxes = [...week([[-3, 4], [15, 24], [9, 9]]).matchAll(/margin-left:([\d.]+)%;width:([\d.]+)%/g)].map(([, left, width]) => [Number(left), Number(width)])
    expect(boxes).toHaveLength(3)
    expect(boxes[0][0]).toBe(0)
    expect(boxes[1][0] + boxes[1][1]).toBeCloseTo(100, 1)
    for (const [left, width] of boxes) expect(left + width).toBeLessThanOrEqual(100.02)
  })
})
