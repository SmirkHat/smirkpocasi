import { describe, expect, it } from 'vitest'
import { normalizeOpenMeteo } from '../api/normalizers/openmeteo'
import { hourlyValues } from '../server/benchmark/series'
import { REQUESTED_FORECAST_DAYS, extractForecastSeries } from './forecastSeries'
import { buildMergedForecastDays } from './hourlyForecast'

const HOUR = 3_600_000
const START = Date.parse('2026-12-24T23:00:00Z')
const pragueTime = (hour: number) => new Date(START + (hour + 1) * HOUR).toISOString().slice(0, 16)

/** What Open-Meteo sends: whole days from local midnight, the value of `field` at `hour` from `values`, else 0. */
function openMeteo(values: Record<string, Record<number, number>>, days = REQUESTED_FORECAST_DAYS) {
  const hours = Array.from({ length: days * 24 }, (_, hour) => hour)
  const column = (field: string, rest: number) => hours.map((hour) => values[field]?.[hour] ?? rest)
  return {
    utc_offset_seconds: 3600,
    hourly: {
      time: hours.map(pragueTime),
      temperature_2m: hours,
      wind_speed_10m: column('wind_speed_10m', 5),
      precipitation: column('precipitation', 0),
      precipitation_probability: column('precipitation_probability', 0),
      weather_code: column('weather_code', 3),
    },
  }
}

const seriesOf = (id: string, raw: unknown, weight = 3) =>
  extractForecastSeries({ id, name: id, weight }, id === 'icon_d2' || id === 'gfs' ? normalizeOpenMeteo(raw) : { raw }, new Set())
const merge = (...forecastSeries: any[]) => buildMergedForecastDays({ forecastSeries })
const at = (days: ReturnType<typeof merge>['days'], hour: number) =>
  days.flatMap((day) => day.hours).find((row) => row.time.getTime() === START + hour * HOUR)

describe('the hour a forecast row describes', () => {
  it('starts at its time: Open-Meteo rain stamped 15:00 fell between 14:00 and 15:00', () => {
    const { days } = merge(seriesOf('icon_d2', openMeteo({ precipitation: { 15: 2 }, precipitation_probability: { 15: 80 } })))
    expect(at(days, 14)).toMatchObject({ temperature: 14, precipMm: 2, precipProb: 80 })
    expect(at(days, 15)).toMatchObject({ temperature: 15, precipMm: 0, precipProb: 0 })
  })

  it('takes the sky from its start and rain from the code that covers it', () => {
    const answer = openMeteo({ precipitation: { 15: 2 }, weather_code: { 14: 1, 15: 61, 16: 2 } })
    const { days } = merge(seriesOf('icon_d2', answer))
    expect([13, 14, 15, 16].map((hour) => at(days, hour)?.weatherCode)).toEqual([3, 61, 2, 2])
  })

  it('counts rain before midnight for the day that is ending, on the last day too', () => {
    const { days } = merge(seriesOf('icon_d2', openMeteo({ precipitation: { 24: 3, [7 * 24]: 4 } })))
    expect(days.map((day) => [day.hours.length, day.precipSum])).toEqual([[24, 3], ...Array(5).fill([24, 0]), [24, 4]])
  })

  it('does not lose or repeat rain on the day with 25 hours', () => {
    const first = Date.parse('2026-10-23T22:00:00Z')
    const hours = Array.from({ length: 8 * 24 }, (_, hour) => hour)
    // Stamped with one offset past the clock change, as Open-Meteo does.
    const time = hours.map((hour) => new Date(first + (hour + 2) * HOUR).toISOString().slice(0, 16))
    const hourly = { time, temperature_2m: hours, precipitation: hours.map(() => 1) }
    const { days } = merge(seriesOf('icon_d2', { utc_offset_seconds: 7200, hourly }))
    expect(days.slice(0, 3).map((day) => day.precipSum)).toEqual([24, 25, 24])
  })

  it('leaves Yr alone, whose rain is for the next hour already', () => {
    const step = (hour: number, rain: number) => ({
      time: new Date(START + hour * HOUR).toISOString(),
      data: { instant: { details: { air_temperature: 5 } }, next_1_hours: { details: { precipitation_amount: rain }, summary: {} } },
    })
    const { days } = merge(seriesOf('yr', { properties: { timeseries: [step(14, 2), step(15, 0)] } }))
    expect([14, 15].map((hour) => at(days, hour)?.precipMm)).toEqual([2, 0])
  })

  it('spreads an OpenWeatherMap total over the three hours that end at its time', () => {
    const item = { dt: (START + 15 * HOUR) / 1000, main: { temp: 6 }, rain: { '3h': 3 }, pop: 0.5 }
    const { days } = merge(seriesOf('openweathermap', { forecast: { list: [item] } }))
    expect([12, 13, 14, 15].map((hour) => [at(days, hour)?.precipMm, at(days, hour)?.temperature])).toEqual([[1, null], [1, 6], [1, 6], [null, 6]])
  })

  it('reads the start of the rain interval from SMHI', () => {
    const item = (hour: number, rain: number) => ({
      time: new Date(START + hour * HOUR).toISOString(),
      intervalParametersStartTime: new Date(START + (hour - 1) * HOUR).toISOString(),
      data: { air_temperature: hour, precipitation_amount_mean: rain },
    })
    const { days } = merge(seriesOf('smhi', { timeSeries: [item(14, 0), item(15, 2)] }))
    expect(at(days, 14)).toMatchObject({ temperature: 14, precipMm: 2 })
  })
})

describe('rain in the benchmark', () => {
  const epoch = (hour: number) => (START + hour * HOUR) / 1000
  const stamped = { precipitation: { 9: 1, 10: 2, 15: 3 } }
  const rainFrom = (values: ReturnType<typeof hourlyValues>) => [8, 9, 10, 14, 15, 16].map((hour) => values.get(epoch(hour))?.rain)

  it('stays filed under the hour every provider stamped, so new scores compare with stored ones', () => {
    const rows = Array.from({ length: 24 }, (_, hour) => stamped.precipitation[hour] ?? 0)
    const aladin = { forecastTimeIso: '2026-12-25 00:00:00', parameterValues: { PRECIPITATION_TOTAL: rows, TEMPERATURE: rows } }
    const yr = {
      properties: {
        timeseries: rows.map((rain, hour) => ({
          time: new Date(START + hour * HOUR).toISOString(),
          data: { instant: { details: { air_temperature: 5 } }, next_1_hours: { details: { precipitation_amount: rain } } },
        })),
      },
    }
    for (const series of [seriesOf('icon_d2', openMeteo(stamped)), seriesOf('aladin', aladin), seriesOf('yr', yr)]) {
      expect(rainFrom(hourlyValues({ series: [series as any] }))).toEqual([0, 1, 2, 0, 3, 0])
    }
  })

  it('is filed under the end of the hour for the consensus, like the gauges', () => {
    const series = ['icon_d2', 'gfs'].map((id) => seriesOf(id, openMeteo(stamped))) as any[]
    const values = hourlyValues({ series, isConsensus: true })
    expect(rainFrom(values)).toEqual([0, 1, 2, 0, 3, 0])
    expect(values.get(epoch(9))?.temperature).toBe(9)
  })

  it('is filed under the end of the hour also when only one source answered', () => {
    const step = (hour: number) => ({
      time: new Date(START + hour * HOUR).toISOString(),
      data: { instant: { details: { air_temperature: 5 } }, next_1_hours: { details: { precipitation_amount: stamped.precipitation[hour + 1] ?? 0 } } },
    })
    const yr = seriesOf('yr', { properties: { timeseries: Array.from({ length: 24 }, (_, hour) => step(hour)) } })
    expect(rainFrom(hourlyValues({ series: [yr as any], isConsensus: true }))).toEqual([0, 1, 2, 0, 3, 0])
  })

  it('does not stretch the reach of a source by the closing hour', () => {
    const values = hourlyValues({ series: [seriesOf('icon_d2', openMeteo(stamped)) as any] })
    expect(Math.max(...values.keys())).toBe(epoch(7 * 24 - 1))
  })
})
