import {
  DEFAULT_TIME_ZONE,
  buildMergedForecastDays,
  dayKey,
  type ForecastDay,
  type HourlyCalculations,
  type HourlyPoint,
} from './hourlyForecast'
import { withTemperatureErrors } from './temperatureError'

const HOUR_FIELDS = ['temperature', 'precipMm', 'precipProb', 'windSpeed', 'windDirection', 'weatherCode'] as const
const DECIMALS = 1e6

type HourField = (typeof HOUR_FIELDS)[number]
export type CompactForecast = {
  days: Array<Pick<ForecastDay, 'key' | 'tempMin' | 'tempMax' | 'tempMaxError' | 'precipSum' | 'weatherCode'> & { time: number; hours: number }>
  hours: { time: number[] } & Record<HourField, (number | null)[]>
}

function shorten(value: number | null) {
  return value === null ? null : Math.round(value * DECIMALS) / DECIMALS
}

export function encodeForecast(days: ForecastDay[]): CompactForecast {
  const hours = days.flatMap((day) => day.hours)
  const column = (field: HourField) => hours.map((hour) => shorten(hour[field]))
  return {
    days: days.map((day) => ({
      key: day.key,
      time: day.date.getTime(),
      tempMin: shorten(day.tempMin),
      tempMax: shorten(day.tempMax),
      tempMaxError: shorten(day.tempMaxError ?? null),
      precipSum: shorten(day.precipSum),
      weatherCode: day.weatherCode,
      hours: day.hours.length,
    })),
    hours: {
      time: hours.map((hour) => hour.time.getTime()),
      ...(Object.fromEntries(HOUR_FIELDS.map((field) => [field, column(field)])) as Record<HourField, (number | null)[]>),
    },
  }
}

/** For hours whose inputs are not here: in the compact answer, and before any answer. */
export function noCalculations(): HourlyCalculations {
  const empty = (method: 'robust-mean' | 'weighted-mean' | 'circular-mean') => ({ method, result: null, inputs: [] })
  return {
    temperature: empty('robust-mean'),
    precipMm: empty('weighted-mean'),
    precipProb: empty('weighted-mean'),
    windSpeed: empty('robust-mean'),
    windDirection: empty('circular-mean'),
  }
}

export function decodeForecast({ days, hours }: CompactForecast): ForecastDay[] {
  let start = 0
  return days.map(({ time, hours: count, ...day }) => {
    const points = hours.time.slice(start, start + count).map((hourTime, offset): HourlyPoint => {
      const date = new Date(hourTime)
      const at = (field: HourField) => hours[field][start + offset]
      return {
        key: date.toISOString(),
        dayKey: day.key,
        time: date,
        temperature: at('temperature'),
        precipMm: at('precipMm'),
        precipProb: at('precipProb'),
        windSpeed: at('windSpeed'),
        windDirection: at('windDirection'),
        weatherCode: at('weatherCode'),
        sources: [],
        calculations: noCalculations,
      }
    })
    start += count
    return { ...day, date: new Date(time), hours: points }
  })
}

/** The same merge for the full bundle in the browser and for the compact one on the server. */
export function mergeBundleForecast({ weather, consensus }) {
  const temperature = consensus?.consensus?.temperature ?? null
  const shift = consensus?.observationBlend?.temperature?.shift ?? 0
  const timeZone = weather?.timezone ?? DEFAULT_TIME_ZONE
  const { days, ...merged } = buildMergedForecastDays({
    hourly: weather?.hourly,
    daily: weather?.daily,
    utcOffsetSeconds: weather?.utc_offset_seconds,
    timeZone,
    forecastSeries: consensus?.forecastSeries,
    current: temperature !== null || shift ? { temperature, shift, at: consensus.updatedAt } : undefined,
  })
  const today = dayKey(new Date(consensus?.updatedAt ?? Date.now()), timeZone)
  return { ...merged, days: withTemperatureErrors(days, consensus?.forecastSeries, today) }
}

/**
 * The home page without the heavy hourly series (`forecastSeries`, `aladin`, `observationBlend`).
 * `fieldSources` stays in the compact bundle (~2 kB gzipped) so source popovers render by default
 * without disabling SSE streaming or downloading every model's hourly arrays.
 */
export function compactHomeBundle(bundle) {
  const { forecastSeries, fieldSources, precipitationGroups, observationBlend, aladin, ...consensus } = bundle.consensus
  const { hourly, hourly_units, ...weather } = bundle.weather ?? {}
  let compactFieldSources: Record<string, unknown> | undefined
  if (fieldSources) {
    const { precipitationGroups: _pg, ...rest } = fieldSources
    compactFieldSources = rest
  }
  return {
    ...bundle,
    weather: bundle.weather && weather,
    consensus: {
      ...consensus,
      ...(compactFieldSources ? { fieldSources: compactFieldSources } : {}),
    },
    forecast: encodeForecast(mergeBundleForecast(bundle).days),
  }
}
