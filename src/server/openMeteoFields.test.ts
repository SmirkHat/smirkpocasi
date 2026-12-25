import { describe, expect, it } from 'vitest'
import { normalizeOpenMeteo } from '../api/normalizers/openmeteo'
import { PROVIDERS } from '../config/providers'
import { slimOpenMeteoHourly } from '../utils/forecastSeries'
import { buildMergedForecastDays } from '../utils/hourlyForecast'
import { openMeteoFields } from './fetchProvidersServer'

const NOW = Date.parse('2026-12-24T21:37:00Z')
const HOURS = Array.from({ length: 24 }, (_, hour) => `2026-12-24T${String(hour).padStart(2, '0')}:00`)
const EVERYTHING = openMeteoFields({ id: 'gfs', endpoint: '/v1/ecmwf' }).hourly
const MODELS = PROVIDERS.filter(({ enabled, endpoint, model }) => enabled && (endpoint || model))

/** An answer with a different number in every field and hour, so a missing field cannot go unnoticed. */
function answer({ current, hourly }: { current?: string; hourly: string }, neverSent: string[] = []) {
  const value = (field: string, hour: number) => (neverSent.includes(field) ? null : 900 + field.length + hour / 10)
  return {
    utc_offset_seconds: 3600,
    ...(current && {
      current: { time: '2026-12-24T22:30', interval: 900, ...Object.fromEntries(current.split(',').map((field) => [field, value(field, 0)])) },
    }),
    hourly: { time: HOURS, ...Object.fromEntries(hourly.split(',').map((field) => [field, HOURS.map((_, hour) => value(field, hour))])) },
  }
}

function mergedHours(raw: unknown) {
  const { days } = buildMergedForecastDays({ forecastSeries: [{ id: 'model', weight: 3, kind: 'openmeteo', data: slimOpenMeteoHourly(raw) }] })
  return days.flatMap((day) => day.hours)
}

describe('openMeteoFields', () => {
  it.each(MODELS.map((provider) => [provider.id, provider] as const))('asks %s for everything the page reads and it sends', (_id, provider) => {
    const asked = openMeteoFields(provider)
    const neverSent = EVERYTHING.split(',').filter((field) => !(asked.current ?? asked.hourly).split(',').includes(field))
    const complete = asked.current ? { current: EVERYTHING, hourly: EVERYTHING } : { hourly: `${EVERYTHING},temperature_2m_spread` }

    const { raw, ...values } = normalizeOpenMeteo(answer(asked), NOW)
    const { raw: completeRaw, ...completeValues } = normalizeOpenMeteo(answer(complete, neverSent), NOW)
    if (provider.endpoint) Object.assign(completeValues, { temperatureSpread: values.temperatureSpread })
    expect(values).toEqual(completeValues)
    expect(JSON.stringify(mergedHours(raw))).toBe(JSON.stringify(mergedHours(completeRaw)))
    expect(mergedHours(raw)).toHaveLength(HOURS.length)
  })

  it('leaves out only what a model never sends', () => {
    expect(openMeteoFields({ id: 'gfs', endpoint: '/v1/gfs' }).current).toBe(EVERYTHING)
    expect(openMeteoFields({ id: 'aicon', endpoint: '/v1/dwd-icon' })).toEqual({
      current: 'temperature_2m,dew_point_2m,precipitation,wind_speed_10m,wind_direction_10m,relative_humidity_2m,pressure_msl',
      hourly: 'temperature_2m,precipitation,wind_speed_10m,wind_direction_10m',
    })
  })

  it('gets sunrise from more than one model, but not from all', () => {
    const withSun = MODELS.filter((provider) => openMeteoFields(provider).daily)
    expect(withSun.map(({ id }) => id)).toEqual(['ecmwf_ifs', 'icon_seamless', 'gfs'])
  })
})
