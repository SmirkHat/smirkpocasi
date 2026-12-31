import { distanceMeters } from '../src/utils/locationPolicy'
import { metersPerSecondToKmh } from '../src/utils/weatherMath'

type Place = { lat: number; lon: number }
type Step = { time: string; temperature: number | null; windSpeed: number | null }
type FrenchPoint = {
  position: Place
  updated_on: number
  forecast: { dt: number; T?: { value?: number | null }; wind?: { speed?: number | null } }[]
}
type MeteopressPoint = Place & {
  generated: string
  data: { hours: Record<string, { datumcas: string; temp?: number; wind_speed?: number }> }
}

const HOUR = 3_600_000

function checkPoint(requested: Place, returned: Place, updated: number) {
  if (!Number.isFinite(returned?.lat) || !Number.isFinite(returned?.lon) || distanceMeters(requested, returned) > 20_000) {
    throw new Error('Bodová předpověď je pro jiné místo.')
  }
  const age = Date.now() - updated
  if (!Number.isFinite(age) || age < -5 * 60_000 || age > 24 * HOUR) throw new Error('Neplatný čas vydání předpovědi.')
}

function step(time: number, degrees: number | null | undefined, speed: number | null | undefined): Step[] {
  if (!Number.isFinite(time) || time % HOUR || Math.abs(Date.now() - time) > 16 * 24 * HOUR) return []
  const temperature = typeof degrees === 'number' && degrees >= -80 && degrees <= 60 ? degrees : null
  const windSpeed = typeof speed === 'number' && speed >= 0 && speed <= 100 ? metersPerSecondToKmh(speed) : null
  if (temperature === null && windSpeed === null) return []
  return [{ time: new Date(time).toISOString(), temperature, windSpeed }]
}

export function frenchPointSteps(point: FrenchPoint, place: Place) {
  checkPoint(place, point.position, Number.isFinite(point.updated_on) ? point.updated_on * 1000 : NaN)
  // The Prague series has overlapping six-hour rain totals every three hours.
  return point.forecast.flatMap((row) => Number.isInteger(row?.dt) ? step(row.dt * 1000, row.T?.value, row.wind?.speed) : [])
}

export function meteopressSteps(point: MeteopressPoint, place: Place) {
  checkPoint(place, point, Date.parse(point.generated))
  // "actual" has no observation timestamp or station id. Only score explicit forecast hours.
  return Object.values(point.data.hours).flatMap((row) =>
    /(?:Z|[+-]\d\d:\d\d)$/.test(row?.datumcas) ? step(Date.parse(row.datumcas), row.temp, row.wind_speed) : [],
  )
}

async function load(url: URL, place: Place) {
  url.searchParams.set('lat', String(place.lat))
  url.searchParams.set('lon', String(place.lon))
  const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'error', cache: 'no-store' })
  if (!response.ok) throw new Error(`Bodová předpověď HTTP ${response.status}`)
  return response.json()
}

export function frenchPointEnabled() {
  return process.env.METEOFRANCE_BENCHMARK_ENABLED === '1' && Boolean(process.env.METEOFRANCE_POINT_TOKEN?.trim())
}

export async function fetchFrenchPoint(place: Place) {
  if (!frenchPointEnabled()) throw new Error('Météo-France není povoleno.')
  const url = new URL('https://webservice.meteofrance.com/forecast')
  url.searchParams.set('token', process.env.METEOFRANCE_POINT_TOKEN!.trim())
  return { steps: frenchPointSteps(await load(url, place), place) }
}

export function meteopressEnabled() {
  return process.env.METEOPRESS_BENCHMARK_ENABLED === '1'
}

export async function fetchMeteopressPoint(place: Place) {
  if (!meteopressEnabled()) throw new Error('Meteopress není povolen.')
  const url = new URL('https://api.meteopress.cz/v1/mobile-header-today2')
  return { steps: meteopressSteps(await load(url, place), place) }
}
