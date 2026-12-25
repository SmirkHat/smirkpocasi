import type { RiverStation } from './riverStations'

type LevelPoint = { t: string; v: number }

/** ČHMÚ's official forecast as /api/hydro passes it on. Missing means unknown, never that no water is coming. */
export type RiverForecast = {
  issuedAt: string
  /** The highest level still ahead. */
  peak: LevelPoint
  points: LevelPoint[]
  /** The highest flood level the forecast reaches, null when it cannot be told. */
  floodLevel: number | null
}

const ON_WEEKDAY = ['v neděli', 'v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu']

function dayWord(time: string, now: number) {
  const day = new Date(time)
  const today = new Date(now)
  const isDaysAhead = (days: number) => day.toDateString() === new Date(today.getFullYear(), today.getMonth(), today.getDate() + days).toDateString()
  if (isDaysAhead(0)) return 'dnes'
  return isDaysAhead(1) ? 'zítra' : ON_WEEKDAY[day.getDay()]
}

/** The top of a rise, or where a steady or falling river ends up. */
export function forecastSummary({ forecast, height }: RiverStation, now: number) {
  if (!forecast) return null
  const { peak, points } = forecast
  if (height != null && peak.v > height) return `nejvýš ${Math.round(peak.v)} cm ${dayWord(peak.t, now)}`
  const last = points.at(-1)!
  return `${dayWord(last.t, now)} ${Math.round(last.v)} cm`
}
