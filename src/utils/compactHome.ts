import { slimAladinForecast } from './forecastSeries'
import {
  adaptAladinNowcast,
  buildMergedForecastDays,
  type ForecastDay,
  type HourlyCalculations,
  type HourlyPoint,
} from './hourlyForecast'

const HOUR_FIELDS = ['temperature', 'precipMm', 'precipProb', 'windSpeed', 'windDirection', 'weatherCode'] as const
const DECIMALS = 1e6

type HourField = (typeof HOUR_FIELDS)[number]
export type CompactForecast = {
  days: Array<Pick<ForecastDay, 'key' | 'tempMin' | 'tempMax' | 'precipSum' | 'weatherCode'> & { time: number; hours: number }>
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

function noCalculations(): HourlyCalculations {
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
  const shift = consensus?.observationBlend?.temperature?.shift
  return buildMergedForecastDays({
    hourly: weather?.hourly,
    daily: weather?.daily,
    utcOffsetSeconds: weather?.utc_offset_seconds,
    timeZone: weather?.timezone,
    forecastSeries: consensus?.forecastSeries,
    observed: shift ? { shift, at: consensus.updatedAt } : undefined,
  })
}

function nowcastOnly(aladin) {
  if (!aladin) return null
  // The strip falls back to hourly precipitation when the nowcast has no moments left.
  return adaptAladinNowcast(aladin).length ? { nowCasting: aladin.nowCasting } : slimAladinForecast(aladin)
}

/**
 * The home page without the inputs of its calculations. They were 80 % of the answer and only show up with
 * "Zdroje u hodnot" switched on; that view asks for the whole bundle instead.
 */
export function compactHomeBundle(bundle) {
  const { forecastSeries, fieldSources, precipitationGroups, observationBlend, ...consensus } = bundle.consensus
  const { hourly, hourly_units, ...weather } = bundle.weather ?? {}
  const needsHourlyChance = consensus.consensus?.precipitationProbability == null && hourly
  return {
    ...bundle,
    weather: bundle.weather && {
      ...weather,
      ...(needsHourlyChance && {
        hourly: { time: hourly.time, precipitation_probability: hourly.precipitation_probability },
      }),
    },
    consensus: { ...consensus, aladin: nowcastOnly(consensus.aladin) },
    forecast: encodeForecast(mergeBundleForecast(bundle).days),
  }
}
