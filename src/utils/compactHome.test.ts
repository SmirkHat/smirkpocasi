import { describe, expect, it } from 'vitest'
import { compactHomeBundle, decodeForecast, mergeBundleForecast } from './compactHome'
import { adaptNowcastPrecip } from './chartAdapters'
import { formatPercent, formatPrecipitation, formatTemperature, formatWind, formatWindDirection } from './formatters'

const START = Date.parse('2026-12-24T23:00:00Z')
const HOURS = 100
const HOUR_MS = 3_600_000

/** Repeatable noise with long decimals, like the averages of real models. */
const noise = (seed: number, hour: number) => Math.sin(seed * 12.9898 + hour * 78.233) * 7.123456789
const range = <T,>(make: (hour: number) => T) => Array.from({ length: HOURS }, (_, hour) => make(hour))
const localTime = (hour: number) => new Date(START + hour * HOUR_MS + HOUR_MS).toISOString().slice(0, 16)

function openMeteoHourly(seed: number) {
  return {
    time: range(localTime),
    temperature_2m: range((hour) => (hour > 90 ? null : noise(seed, hour))),
    precipitation: range((hour) => Math.max(0, noise(seed + 1, hour) - 4)),
    precipitation_probability: range((hour) => Math.abs(noise(seed + 2, hour)) * 14),
    wind_speed_10m: range((hour) => Math.abs(noise(seed + 3, hour)) * 5),
    wind_direction_10m: range((hour) => Math.abs(noise(seed + 4, hour)) * 50),
    weather_code: range((hour) => [0, 2, 3, 61, 71][Math.floor(Math.abs(noise(seed, hour))) % 5]),
  }
}

function steps(seed: number) {
  const hourly = openMeteoHourly(seed)
  return range((hour) => ({
    time: new Date(START + hour * HOUR_MS).toISOString(),
    temperature: hourly.temperature_2m[hour],
    precipitation: hourly.precipitation[hour],
    precipitationProbability: null,
    windSpeed: hourly.wind_speed_10m[hour],
    windDirection: hourly.wind_direction_10m[hour],
  }))
}

function bundle() {
  const daily = { time: ['2026-12-25'], temperature_2m_max: [9], temperature_2m_min: [1], precipitation_sum: [2] }
  return {
    weather: { timezone: 'Europe/Prague', utc_offset_seconds: 3600, current: { visibility: 9000 }, daily, hourly: openMeteoHourly(1) },
    warnings: [{ event: 'Náledí' }],
    aqi: { aqi: 20 },
    consensus: {
      consensus: { temperature: 5.123456789, precipitationProbability: 12 },
      sources: [{ id: 'arome', status: 'ok' }],
      currentRain: { state: 'unknown' },
      forecastSeries: [
        ...[2, 3, 4, 5].map((seed) => ({ id: `model${seed}`, name: `Model ${seed}`, weight: seed, kind: 'openmeteo', data: openMeteoHourly(seed) })),
        { id: 'tomorrowio', name: 'Tomorrow.io', weight: 2, kind: 'steps', data: { steps: steps(6) } },
      ],
      fieldSources: { temperature: [] },
      precipitationGroups: {},
      observationBlend: { temperature: { value: 6.4, weight: 0.6, shift: 1.3, stations: 2 } },
      updatedAt: '2026-12-24T23:00:00Z',
      aladin: {
        forecastTimeIso: '2026-12-24 23:00:00',
        parameterValues: { PRECIPITATION_TOTAL: range(() => 0.4), TEMPERATURE: range(() => 3) },
        nowCasting: { nowIdx: 0, nowUtc: '2026-12-24 23:00:00', intervalMinutes: 10, moments: [{ rainAmountMillimetersPerHour: 1.5 }] },
      },
    },
    updatedAt: '2026-12-24T23:00:00Z',
  }
}

const throughNetwork = (value) => JSON.parse(JSON.stringify(value))

function shown(days: ReturnType<typeof decodeForecast>) {
  return days.map((day) => ({
    key: day.key,
    date: day.date.getTime(),
    range: [formatTemperature(day.tempMin), formatTemperature(day.tempMax), formatPrecipitation(day.precipSum), day.weatherCode],
    hours: day.hours.map((hour) => [
      hour.time.getTime(),
      hour.dayKey,
      formatTemperature(hour.temperature),
      formatPrecipitation(hour.precipMm),
      formatPercent(hour.precipProb),
      formatWind(hour.windSpeed),
      formatWindDirection(hour.windDirection),
      hour.weatherCode,
    ]),
  }))
}

describe('compact home bundle', () => {
  const full = bundle()
  const compact = throughNetwork(compactHomeBundle(full))

  it('shows the same forecast as merging every series in the browser', () => {
    const merged = mergeBundleForecast(full).days
    expect(merged.flatMap((day) => day.hours)).toHaveLength(HOURS)
    expect(shown(decodeForecast(compact.forecast))).toEqual(shown(merged))
  })

  it('carries what stations measure now into the first hours', () => {
    const temperatureAt = (days: ReturnType<typeof decodeForecast>, hour: number) => days.flatMap((day) => day.hours)[hour].temperature
    const { observationBlend, ...withoutStations } = full.consensus
    const models = mergeBundleForecast({ ...full, consensus: withoutStations }).days
    const shown = decodeForecast(compact.forecast)
    expect(temperatureAt(shown, 0) - temperatureAt(models, 0)).toBeCloseTo(1.3)
    expect(temperatureAt(shown, 24)).toBeCloseTo(temperatureAt(models, 24))
  })

  it('keeps everything else the page reads and leaves out the calculation inputs', () => {
    expect(compact.consensus.consensus).toEqual(full.consensus.consensus)
    expect(compact.consensus.sources).toEqual(full.consensus.sources)
    expect(compact.consensus.currentRain).toEqual(full.consensus.currentRain)
    expect(compact).toMatchObject({ warnings: full.warnings, aqi: full.aqi, updatedAt: full.updatedAt })
    expect(compact.weather).toMatchObject({ current: full.weather.current, daily: full.weather.daily, timezone: 'Europe/Prague' })
    for (const dropped of ['forecastSeries', 'fieldSources']) expect(compact.consensus).not.toHaveProperty(dropped)
    expect(compact.weather).not.toHaveProperty('hourly')
  })

  it('draws the same rain strip, also when the nowcast has run out', () => {
    expect(adaptNowcastPrecip(compact.consensus.aladin)).toEqual(adaptNowcastPrecip(full.consensus.aladin))
    const withoutMoments = bundle()
    withoutMoments.consensus.aladin.nowCasting.moments = []
    const { aladin } = throughNetwork(compactHomeBundle(withoutMoments)).consensus
    expect(adaptNowcastPrecip(aladin)).toEqual(adaptNowcastPrecip(withoutMoments.consensus.aladin))
  })

  it('keeps the hourly chance of rain when the consensus has none', () => {
    const withoutChance = bundle()
    withoutChance.consensus.consensus.precipitationProbability = null
    expect(compactHomeBundle(withoutChance).weather.hourly.precipitation_probability).toHaveLength(HOURS)
  })

  it('works without the Open-Meteo baseline', () => {
    const { weather, forecast } = throughNetwork(compactHomeBundle({ ...bundle(), weather: null }))
    expect(weather).toBeNull()
    expect(decodeForecast(forecast).length).toBeGreaterThan(3)
  })
})
