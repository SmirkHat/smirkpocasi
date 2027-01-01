import { describe, expect, it } from 'vitest'
import { extractForecastSeries } from '../../utils/forecastSeries'
import { seaLevelPressure } from '../../utils/weatherMath'
import { normalizeCHMI } from './chmi'
import { normalizeMeteocentrum } from './meteocentrum'
import { normalizeMeteosource } from './meteosource'
import { normalizeNeighborStation } from './neighborStation'
import { normalizeNws } from './nws'
import { normalizeWeatherApi } from './weatherapi'
import { normalizeWeatherCom } from './weathercom'
import { normalizeWttr } from './wttr'

const NOW = Date.parse('2026-12-24T21:50:00Z')

describe('values a provider does not know', () => {
  it('stay unknown: weather.com sends null gusts in calm air', () => {
    const { windGust, windSpeed, temperature } = normalizeWeatherCom({ current: { windGust: null, windSpeed: 11, temperature: null } })
    expect(windGust).toBeNull()
    expect(temperature).toBeNull()
    expect(windSpeed).toBe(11)
  })
})

describe('units', () => {
  it('reads ČHMÚ station wind in m/s, like In-počasí shows 10 and 14 km/h for the same station', () => {
    const value = normalizeCHMI({
      station: { elevation: 260.5 },
      current: { temperature: 5.2, windSpeed: 2.9, windGust: 3.8, pressure: 988.2 },
    })
    expect(value.windSpeed).toBeCloseTo(10.4, 1)
    expect(value.windGust).toBeCloseTo(13.7, 1)
    expect(value.pressure).toBeCloseTo(1020, 0)
  })

  it('keeps km/h from personal stations', () => {
    expect(normalizeNeighborStation({ current: { windSpeedKmh: 12, windGustKmh: 20 } })).toMatchObject({ windSpeed: 12, windGust: 20 })
    expect(normalizeNeighborStation({ current: { windSpeed: 5, windGust: 10 } })).toMatchObject({ windSpeed: 18, windGust: 36 })
  })

  it('never passes station pressure for sea level pressure', () => {
    const value = normalizeNeighborStation({ station: { altitude: 198 }, current: { temperature: 4.6, stationPressure: 993.7 } })
    expect(value.pressure).toBeCloseTo(1018.2, 0)
    expect(normalizeNeighborStation({ station: {}, current: { stationPressure: 983.6 } }).pressure).toBeNull()
    expect(seaLevelPressure(1013, 0, 15)).toBeCloseTo(1013)
  })

  it('keeps NWS visibility in metres', () => {
    const visibility = { unitCode: 'wmoUnit:m', value: 11270 }
    expect(normalizeNws({ observation: { properties: { visibility } } }).visibility).toBe(11270)
  })
})

describe('the right hour', () => {
  it('reads the wttr chance of rain for now, not for midnight', () => {
    const chances = [30, 63, 71, 80, 70, 29, 28, 18]
    const hourly = chances.map((chanceofrain, slot) => ({ time: String(slot * 300), chanceofrain: String(chanceofrain) }))
    expect(normalizeWttr({ weather: [{ hourly }] }, NOW).precipitationProbability).toBe(18)
  })

  it('reads the WeatherAPI hour by epoch and counts snow', () => {
    const hour = Array.from({ length: 24 }, (_, index) => ({
      time_epoch: Date.parse('2026-12-23T23:00:00Z') / 1000 + index * 3600,
      chance_of_rain: 0,
      chance_of_snow: index === 22 ? 80 : 0,
    }))
    const value = normalizeWeatherApi({ current: {}, forecast: { forecastday: [{ hour }] } }, NOW)
    expect(value.precipitationProbability).toBe(80)
  })

  it('reads Meteosource hours in the UTC we asked for', () => {
    const raw = { hourly: { data: [{ date: '2026-12-24T21:00:00', temperature: 5 }, { date: '2026-12-24T22:00:00', temperature: 5 }] } }
    const series = extractForecastSeries({ id: 'meteosource', weight: 2 }, normalizeMeteosource(raw), new Set())
    expect(new Date(series?.data.steps[0].time).toISOString()).toBe('2026-12-24T21:00:00.000Z')
  })

  it('reads Meteocentrum meteogram hours in UTC and converts wind to km/h', () => {
    const raw = {
      meteogram: {
        timezone: 'UTC',
        hourly: {
          data: [
            { date: '2026-12-24T21:00:00', temperature: 5, wind: { speed: 5, angle: 180 }, precipitation: { total: 0.4 } },
            { date: '2026-12-24T22:00:00', temperature: 4, wind: { speed: 4, angle: 190 }, precipitation: { total: 0 } },
          ],
        },
      },
    }
    const series = extractForecastSeries({ id: 'meteocentrum', weight: 1 }, normalizeMeteocentrum(raw), new Set())
    expect(series?.kind).toBe('steps')
    expect(series?.data.steps[0]).toMatchObject({
      time: '2026-12-24T21:00:00Z',
      temperature: 5,
      windSpeed: 18,
      windDirection: 180,
      precipitation: 0.4,
    })
  })
})
