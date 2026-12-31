import { distanceMeters } from '../utils/locationPolicy'
import { openMeteoSlot, OPEN_METEO_TIMEOUT_MS } from './openMeteoLimit'
import { sharedRun, expiresAfter } from './sharedRuns'

const HOUR = 3_600_000
type Place = { lat: number; lon: number }
export type TemperatureBand = { time: number; low: number; high: number; median: number }

function temperature(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= -100 && n <= 70
}

function percentile(sorted: number[], p: number) {
  const pos = p * (sorted.length - 1)
  const left = Math.floor(pos)
  return Math.round(10 * (sorted[left] + (pos - left) * (sorted[Math.ceil(pos)] - sorted[left]))) / 10
}

export function readAifs(data: any, place: Place): TemperatureBand[] {
  const hourly = data?.hourly
  if (!Array.isArray(hourly?.time) || data.hourly_units?.time !== 'unixtime' || data.hourly_units?.temperature_2m !== '°C') return []
  if (!Number.isFinite(data.latitude) || !Number.isFinite(data.longitude) ||
      distanceMeters(place, { lat: data.latitude, lon: data.longitude }) > 25_000) return []
  const members = Object.keys(hourly).filter(key => /^temperature_2m(?:_member(?:0[1-9]|[1-4]\d|50))?$/.test(key))
  return hourly.time.flatMap((time: number, i: number) => {
    if (!Number.isSafeInteger(time) || time % 3600 !== 0) return []
    const values = members.map(key => hourly[key]?.[i]).filter(temperature).sort((a, b) => a - b)
    // A few missing members are fine, a control run alone conveys no spread.
    if (values.length < 45) return []
    return [{ time: time * 1000, low: percentile(values, 0.1), median: percentile(values, 0.5), high: percentile(values, 0.9) }]
  })
}

export function readClaef(data: any, place: Place, now: number): TemperatureBand[] {
  const feature = data?.features?.[0]
  const params = feature?.properties?.parameters
  if (!Array.isArray(feature?.geometry?.coordinates)) return []
  const [lon, lat] = feature.geometry.coordinates
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return []
  const age = now - Date.parse(data?.reference_time)
  if (!(age >= 0 && age < 18 * HOUR) || !(distanceMeters(place, { lat, lon }) < 2_000)) return []
  if (!Array.isArray(data.timestamps) || !['2t_p10', '2t_p50', '2t_p90'].every(key => params?.[key]?.unit === 'degree Celsius')) return []
  return data.timestamps.flatMap((stamp: string, i: number) => {
    const [low, median, high] = ['2t_p10', '2t_p50', '2t_p90'].map(key => params[key].data?.[i])
    const time = Date.parse(stamp)
    if (!Number.isFinite(time) || ![low, median, high].every(temperature) || low > median || median > high) return []
    return [{ time, low, median, high }]
  })
}

async function aifs(place: Place) {
  const params = new URLSearchParams({
    latitude: String(place.lat), longitude: String(place.lon), hourly: 'temperature_2m',
    models: 'ecmwf_aifs025_ensemble', timeformat: 'unixtime', forecast_days: '7',
  })
  const response = await fetch('https://ensemble-api.open-meteo.com/v1/ensemble?' + params, { signal: AbortSignal.timeout(OPEN_METEO_TIMEOUT_MS) })
  if (!response.ok) throw new Error('AIFS unavailable')
  return readAifs(await response.json(), place)
}

// Leave part of GeoSphere's hourly allowance for the benchmark and station data.
const requests: number[] = []
async function claef(place: Place) {
  const now = Date.now()
  while (requests.length && requests[0] <= now - HOUR) requests.shift()
  if (requests.length >= 180) return []
  requests.push(now)
  const params = new URLSearchParams({ parameters: '2t_p10,2t_p50,2t_p90', lat_lon: `${place.lat},${place.lon}`, output_format: 'geojson' })
  const response = await fetch('https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/ensemble-v2-1h-1km?' + params, { signal: AbortSignal.timeout(4000) })
  if (!response.ok) throw new Error('C-LAEF unavailable')
  return readClaef(await response.json(), place, now)
}

export function compareBands(global: TemperatureBand[], local: TemperatureBand[], now: number) {
  const startHour = Math.floor(now / HOUR) * HOUR
  return [6, 24, 48, 72, 96, 120, 144].flatMap(hours => {
    const time = startHour + hours * HOUR
    const aifs = global.find(band => band.time === time)
    const claef = local.find(band => band.time === time)
    return aifs || claef ? [{ time, aifs, claef }] : []
  })
}

export async function temperatureSpread(place: Place) {
  const lat = Number(place.lat.toFixed(2))
  const lon = Number(place.lon.toFixed(2))
  const grid = { lat, lon }
  const centralEurope = lat >= 44 && lat <= 54 && lon >= 6 && lon <= 23
  const [global, local] = await Promise.all([
    sharedRun<TemperatureBand[]>('aifs-spread', grid, () => openMeteoSlot(() => aifs(grid)), expiresAfter(HOUR)).catch(() => []),
    centralEurope ? sharedRun<TemperatureBand[]>('claef-spread', grid, () => claef(grid), expiresAfter(HOUR)).catch(() => []) : [],
  ])
  return compareBands(global, local, Date.now())
}
