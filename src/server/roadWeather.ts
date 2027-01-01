import { distanceKm } from '../../handlers/chmi'
import { createDataset } from './dataset'
import { withTimeout } from './fetchProvidersServer'

const MINUTE_MS = 60_000
const MAX_REPORT_AGE_MS = 6 * 60 * MINUTE_MS
const MAX_DISTANCE_KM = 40
const ROAD_WEATHER_URL = 'https://api.dopravniinfo.cz/WeatherAreaData.ashx'

type RawRoadArea = {
  Id: number
  AreaName?: string
  PassabilityDescription?: string
  PassabilityAnnotation?: string
  WeatherDescription?: string
  Temperature?: string
  ChangedOnUTC?: string
  X?: number
  Y?: number
}

type IndexedRoadArea = {
  id: number
  areaName: string
  lat: number
  lon: number
  passability: string[]
  annotation: string | null
  weather: string | null
  temperature: string | null
  changedAt: number
}

export type RoadWeatherReport = {
  areaName: string
  distanceKm: number
  passability: string[]
  annotation: string | null
  weather: string | null
  temperature: string | null
  changedAt: string
}

/** Inverse Křovák (S-JTSK / EPSG:5514) to Bessel geographic coordinates, within ~100 m of WGS84. */
export function sjtskToWgs84(xEast: number, yNorth: number): { lat: number; lon: number } {
  const X = -yNorth
  const Y = -xEast
  const a = 6377397.155
  const f1 = 299.1528128
  const e2 = (2 * f1 - 1) / (f1 * f1)
  const e = Math.sqrt(e2)
  const phi0 = (49.5 * Math.PI) / 180
  const s0 = (78.5 * Math.PI) / 180
  const pole = ((59 + 42 / 60 + 42.6969 / 3600) * Math.PI) / 180
  const k0 = 0.9999

  const alpha = Math.sqrt(1 + (e2 * Math.cos(phi0) ** 4) / (1 - e2))
  const u0 = Math.asin(Math.sin(phi0) / alpha)
  const k =
    Math.tan(u0 / 2 + Math.PI / 4) /
    (Math.tan(phi0 / 2 + Math.PI / 4) ** alpha *
      ((1 - e * Math.sin(phi0)) / (1 + e * Math.sin(phi0))) ** ((alpha * e) / 2))
  const n = Math.sin(s0)
  const R = ((a * Math.sqrt(1 - e2)) / (1 - e2 * Math.sin(phi0) ** 2)) * k0
  const r0 = R / Math.tan(s0)

  const rho = Math.hypot(X, Y)
  const d = Math.atan2(Y, X) / n
  const s = 2 * Math.atan((r0 / rho) ** (1 / n) * Math.tan(Math.PI / 4 + s0 / 2)) - Math.PI / 2
  const colat = Math.PI / 2 - pole
  const u = Math.asin(Math.max(-1, Math.min(1, Math.cos(colat) * Math.sin(s) - Math.sin(colat) * Math.cos(s) * Math.cos(d))))
  const dv = Math.asin(Math.max(-1, Math.min(1, (Math.cos(s) * Math.sin(d)) / Math.cos(u))))
  const lon = ((42.5 - 17 - 40 / 60) * Math.PI) / 180 - dv / alpha

  let phi = u
  for (let i = 0; i < 10; i += 1) {
    phi =
      2 *
        Math.atan(
          (Math.tan(Math.PI / 4 + u / 2) / k) ** (1 / alpha) *
            ((1 + e * Math.sin(phi)) / (1 - e * Math.sin(phi))) ** (e / 2),
        ) -
      Math.PI / 2
  }
  return { lat: (phi * 180) / Math.PI, lon: (lon * 180) / Math.PI }
}

/** Splits NDIC's `<br/>`-separated prose into plain strings so markup is never injected. */
export function splitRoadLines(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(/<br\s*\/?>/i)
    .map((part) => part.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function parseUtcStamp(value: string | undefined): number {
  if (!value) return NaN
  return Date.parse(value.trim().replace(' ', 'T'))
}

function inCzechia(lat: number, lon: number) {
  return lat >= 48.4 && lat <= 51.2 && lon >= 12.0 && lon <= 19.0
}

function parseAreas(payload: unknown): IndexedRoadArea[] {
  const rows = (payload as { WeatherData?: RawRoadArea[] })?.WeatherData
  if (!Array.isArray(rows)) return []
  const result: IndexedRoadArea[] = []
  for (const row of rows) {
    if (!Number.isFinite(row?.X) || !Number.isFinite(row?.Y) || !row?.AreaName) continue
    const changedAt = parseUtcStamp(row.ChangedOnUTC)
    if (!Number.isFinite(changedAt)) continue
    const point = sjtskToWgs84(row.X as number, row.Y as number)
    if (!inCzechia(point.lat, point.lon)) continue
    result.push({
      id: row.Id,
      areaName: row.AreaName.trim(),
      lat: point.lat,
      lon: point.lon,
      passability: splitRoadLines(row.PassabilityDescription),
      annotation: splitRoadLines(row.PassabilityAnnotation).join(' ') || null,
      weather: splitRoadLines(row.WeatherDescription).join(' ') || null,
      temperature: splitRoadLines(row.Temperature).join(' ') || null,
      changedAt,
    })
  }
  return result
}

const roadAreas = createDataset<IndexedRoadArea[]>({
  ttlMs: 15 * MINUTE_MS,
  keepOnErrorMs: 60 * MINUTE_MS,
  load: async (_, signal) => {
    const response = await fetch(ROAD_WEATHER_URL, {
      signal,
      headers: { Accept: 'application/json', 'User-Agent': 'SmirkPocasi/2.0 (+https://pocasi.smht.eu)' },
    })
    if (!response.ok) throw new Error('NDIC unavailable')
    const parsed = parseAreas(await response.json())
    if (!parsed.length) throw new Error('NDIC returned no areas')
    return parsed
  },
})

export function pickRoadWeather(areas: IndexedRoadArea[], lat: number, lon: number, now: number): RoadWeatherReport | null {
  let best: IndexedRoadArea | null = null
  let bestKm = Infinity
  for (const area of areas) {
    const age = now - area.changedAt
    if (age < -5 * MINUTE_MS || age > MAX_REPORT_AGE_MS) continue
    if (!area.passability.length && !area.weather) continue
    const km = distanceKm(lat, lon, area.lat, area.lon)
    if (km < bestKm) {
      bestKm = km
      best = area
    }
  }
  if (!best || bestKm > MAX_DISTANCE_KM) return null
  return {
    areaName: best.areaName,
    distanceKm: Math.round(bestKm),
    passability: best.passability,
    annotation: best.annotation,
    weather: best.weather,
    temperature: best.temperature,
    changedAt: new Date(best.changedAt).toISOString(),
  }
}

export async function roadWeatherAt(lat: number, lon: number): Promise<RoadWeatherReport | null> {
  if (!inCzechia(lat, lon)) return null
  try {
    const areas = await withTimeout(roadAreas.current(), 4000, 'NDIC')
    return pickRoadWeather(areas, lat, lon, Date.now())
  } catch {
    return null
  }
}
