import { isInCzechBounds } from '../utils/heroTiles'
import { pragueDayKey } from '../utils/hourlyForecast'
import { withoutLongWait } from './dataset'
import { expiresAfter, sharedRunByKey } from './sharedRuns'

type Cadastre = { ku: number; name: string }
export type SoilMoisture = Cadastre & { date: string; value: number; unit: '% VVK' }

const DAY_MS = 86_400_000
const CADASTRES = 'https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/MapServer/7/query'

async function requestJson(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(3000) })
  if (!response.ok) throw new Error(`Soil lookup failed: HTTP ${response.status}`)
  return response.json()
}

async function cadastreAt(lat: number, lon: number): Promise<Cadastre | null> {
  const query = new URLSearchParams({
    geometry: `${lon},${lat}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'kod,nazev',
    returnGeometry: 'false',
    f: 'json',
  })
  const data = await requestJson(`${CADASTRES}?${query}`)
  if (!Array.isArray(data?.features)) throw new Error('Invalid RÚIAN response')
  // A point on a shared boundary may intersect two polygons.
  if (data.features.length !== 1) return null
  const area = data.features[0]?.attributes
  if (!Number.isInteger(area?.kod) || area.kod < 100000 || area.kod > 999999 ||
      typeof area.nazev !== 'string' || !area.nazev.trim()) throw new Error('Invalid RÚIAN cadastre')
  return { ku: area.kod, name: area.nazev }
}

async function readSoil(area: Cadastre): Promise<SoilMoisture> {
  const data = await requestJson(`https://agropocasi.cz/api/soil?code=${area.ku}`)
  if (data?.ku !== area.ku || data.unit !== '% VVK' || !Number.isFinite(data.value) ||
      data.value < 0 || data.value > 100 || typeof data.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(data.date) || !Number.isFinite(Date.parse(data.date)) ||
      new Date(data.date).toISOString().slice(0, 10) !== data.date) {
    throw new Error('Invalid Agropočasí soil report')
  }
  return { ...area, value: data.value, unit: data.unit, date: data.date }
}

async function lookup(lat: number, lon: number) {
  // Even within a single weather grid cell the cadastral code can change.
  const area = await sharedRunByKey(`ruian:${lat},${lon}`, () => cadastreAt(lat, lon), expiresAfter(DAY_MS))
  if (!area) return null
  const soil = await sharedRunByKey(`soil:${area.ku}`, () => readSoil(area), expiresAfter(30 * 60_000))
  // The daily raster normally arrives one to two days late.
  const age = Date.parse(pragueDayKey(new Date(Date.now()))) - Date.parse(soil.date)
  return age >= 0 && age <= 2 * DAY_MS ? soil : null
}

export async function soilAt(lat: number, lon: number): Promise<SoilMoisture | null> {
  if (!isInCzechBounds(lat, lon)) return null
  return withoutLongWait(lookup(lat, lon), 4500)
}
