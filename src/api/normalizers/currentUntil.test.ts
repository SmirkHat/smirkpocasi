import { describe, expect, it } from 'vitest'
import { PROVIDERS } from '../../config/providers'
import { buildResult, newestDownloadAt } from '../../utils/consensusCore'
import { normalizeAccuweather } from './accuweather'
import { normalizeMeteosource } from './meteosource'
import { normalizeOpenWeatherMap } from './openweathermap'
import { normalizePirateWeather } from './pirateweather'
import { normalizePocasiCz } from './pocasicz'
import { normalizeWeatherApi } from './weatherapi'
import { normalizeWeatherbit } from './weatherbit'
import { normalizeWeatherCom } from './weathercom'
import { normalizeWttr } from './wttr'
import { normalizeXweather } from './xweather'

const MINUTE = 60_000
const NOW = Date.parse('2026-12-25T09:40:00Z')

/** Every service that sends a ready-made "now", with the time stamp it gives. */
const SERVICES: [string, (time: number) => any][] = [
  ['Weatherbit', (time) => normalizeWeatherbit({ current: { ts: time / 1000, temp: 5 } })],
  ['Xweather', (time) => normalizeXweather({ conditions: { periods: [{ timestamp: time / 1000, tempC: 5 }] } })],
  ['AccuWeather', (time) => normalizeAccuweather({ current: { EpochTime: time / 1000, Temperature: { Metric: { Value: 5 } } } })],
  ['OpenWeatherMap', (time) => normalizeOpenWeatherMap({ current: { dt: time / 1000, main: { temp: 5 } } })],
  ['WeatherAPI', (time) => normalizeWeatherApi({ current: { last_updated_epoch: time / 1000, temp_c: 5 } })],
  ['Pirate Weather', (time) => normalizePirateWeather({ currently: { time: time / 1000, temperature: 5 } })],
  ['Weather.com', (time) => normalizeWeatherCom({ current: { validTimeUtc: time / 1000, temperature: 5 } })],
  ['Počasí.cz', (time) => normalizePocasiCz({ place: { localNow: new Date(time).toISOString() }, current: { temp: 5 } })],
  ['wttr.in', (time) => {
    const clock = new Date(time).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
    return normalizeWttr({ current_condition: [{ observation_time: clock, temp_C: '5' }], weather: [{ date: new Date(time).toISOString().slice(0, 10) }] }, NOW)
  }],
]

/** The answer when only one source has delivered this value. */
function resultOf(value: any, id = 'yr') {
  const enabled = PROVIDERS.filter((provider) => provider.enabled)
  const index = enabled.findIndex((provider) => provider.id === id)
  return buildResult(enabled.map((_, at) => (at === index ? { status: 'fulfilled', value } : { status: 'rejected', reason: new Error('down') })), NOW)
}

describe('a "now" from the cache of a service or from one that stopped renewing it', () => {
  it.each(SERVICES)('counts for about an hour: %s', (_name, normalize) => {
    expect(resultOf(normalize(NOW - 50 * MINUTE)).consensus.temperature).toBe(5)
    expect(resultOf(normalize(NOW - 70 * MINUTE)).consensus.temperature).toBeNull()
    expect(resultOf(normalize(NOW - 3 * 24 * 60 * MINUTE)).consensus.temperature).toBeNull()
  })

  it('is told by the first hour where the answer has no other time: Meteosource', () => {
    const at = (hour: string) => normalizeMeteosource({ current: { temperature: 5 }, hourly: { data: [{ date: hour }] } })
    expect(resultOf(at('2026-12-25T08:00:00')).consensus.temperature).toBe(5)
    expect(resultOf(at('2026-12-25T07:00:00')).consensus.temperature).toBeNull()
  })

  it('does not come from an old reading either when stations are all that is left', () => {
    const reading = (minutesAgo: number) => ({ temperature: 5, distanceKm: 3, observedAt: new Date(NOW - minutesAgo * MINUTE).toISOString() })
    expect(resultOf(reading(80), 'chmi').consensus.temperature).toBe(5)
    expect(resultOf(reading(100), 'chmi').consensus.temperature).toBeNull()
  })

  it('counts as before where a service gives no time at all', () => {
    expect(resultOf(normalizeWeatherbit({ current: { temp: 5 } })).consensus.temperature).toBe(5)
  })
})

describe('the time of the newest download', () => {
  const source = (id: string, minutesAgo: number, status = 'ok') => ({ id, status, fetchedAt: new Date(NOW - minutesAgo * MINUTE).toISOString() })

  it('is the newest of the sources that are used', () => {
    expect(newestDownloadAt([source('yr', 12), source('gfs', 7), source('gem', 1, 'no-data')])).toBe(NOW - 7 * MINUTE)
    expect(newestDownloadAt([])).toBeNull()
  })
})
