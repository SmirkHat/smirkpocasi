import { isInside, type Point } from '../../handlers/orpAreas'
import { pragueDayKey } from '../utils/hourlyForecast'
import { createDataset } from './dataset'
import { withTimeout } from './fetchProvidersServer'

const DAY = 86_400_000
const LEVELS = ['low', 'moderate', 'considerable', 'high', 'very_high']
const SERVICES = {
  'AT-02': {
    country: 'Rakousko',
    timeZone: 'Europe/Vienna',
    provider: 'LWD Kärnten',
    province: 'Korutany',
    url: 'https://lawinenwarndienst.ktn.gv.at/?lang=en',
  },
  'AT-07': {
    country: 'Rakousko',
    timeZone: 'Europe/Vienna',
    provider: 'LWD Tirol',
    province: 'Tyrolsko',
    url: 'https://avalanche.report/',
  },
  'IT-32-BZ': {
    country: 'Itálie',
    timeZone: 'Europe/Rome',
    provider: 'AINEVA Provinz Bozen / Provincia Bolzano',
    province: 'Jižní Tyrolsko',
    url: 'https://avalanche.report/',
  },
  'IT-32-TN': {
    country: 'Itálie',
    timeZone: 'Europe/Rome',
    provider: 'AINEVA Trentino',
    province: 'Tridentsko',
    url: 'https://avalanche.report/',
  },
}
type Service = keyof typeof SERVICES
type Area = {
  properties: { id: string; start_date?: string; end_date?: string }
  geometry: { type: string; coordinates: number[][][][] }
}
type Bulletin = {
  source?: { provider?: { name?: string } }
  regions: { regionID: string; name: string }[]
  publicationTime: string
  validTime: { startTime: string; endTime: string }
  dangerRatings: { mainValue: string }[]
}

export type ForeignAvalancheReport = {
  country: string
  timeZone: string
  province: string
  provider: string
  url: string
  region: string
  publishedAt: string
  from: string
  until: string
  maximum: number
}

async function read(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, headers: { 'User-Agent': 'SmirkPocasi/1.0 (+https://pocasi.smht.eu)' } })
  if (!response.ok) throw new Error('EAWS unavailable')
  return response.json()
}

function service(id: Service, west: number, south: number, east: number, north: number) {
  const areas = createDataset<Area[]>({
    ttlMs: DAY,
    load: async (_, signal) => {
      const file = await read(`https://regions.avalanches.org/micro-regions/${id}_micro-regions.geojson.json`, signal)
      if (!Array.isArray(file.features)) throw new Error('Missing EAWS boundaries')
      return file.features
    },
  })
  const bulletins = createDataset<Bulletin[]>({
    ttlMs: 5 * 60_000,
    load: async (_, signal) => {
      // The next day's Austrian bulletin takes effect the previous afternoon.
      const now = new Date()
      const dates = [pragueDayKey(now)]
      if (now.getUTCHours() >= 14) dates.push(pragueDayKey(new Date(now.getTime() + DAY)))
      const files = await Promise.all(dates.map(async day => {
        const url = `https://static.avalanche.report/eaws_bulletins/${day}/${day}-${id}.json`
        const file = await read(url, signal).catch(() => null)
        return Array.isArray(file?.bulletins) ? file.bulletins : []
      }))
      return files.flat()
    },
  })
  return { id, areas, bulletins, covers: (lat: number, lon: number) => lat >= south && lat <= north && lon >= west && lon <= east }
}

// The avalanche.report CC BY 4.0 open-data licence covers Tyrol, Carinthia, South Tyrol (Bozen) and Trentino.
const services = [
  service('AT-02', 12.65, 46.37, 15.07, 47.14),
  service('AT-07', 10.09, 46.65, 12.97, 47.75),
  service('IT-32-BZ', 10.38, 46.21, 12.48, 47.10),
  service('IT-32-TN', 10.45, 45.67, 11.97, 46.54),
]

function contains(area: Area, point: Point, day: string) {
  const { start_date, end_date } = area.properties
  if ((start_date && start_date > day) || (end_date && end_date <= day)) return false
  return area.geometry.type === 'MultiPolygon' && area.geometry.coordinates.some(([outer, ...holes]) =>
    isInside(outer, point) && !holes.some(ring => isInside(ring, point)))
}

async function lookup(lat: number, lon: number): Promise<ForeignAvalancheReport | null> {
  const day = pragueDayKey(new Date())
  const matches = await Promise.all(services.filter(s => s.covers(lat, lon)).map(async s => {
    const areas = await s.areas.current().catch(() => [])
    return areas.filter(a => a.properties.id.startsWith(s.id + '-') && contains(a, [lon, lat], day))
      .map(a => ({ service: s, id: a.properties.id }))
  }))
  const regions = matches.flat()
  if (regions.length !== 1) return null
  const { service, id } = regions[0]
  const source = SERVICES[service.id]
  const list = await service.bulletins.current()
  const now = Date.now()
  const current = list.filter(b =>
    b.source?.provider?.name === source.provider && b.regions.some(r => r.regionID === id) &&
    Date.parse(b.publicationTime) <= now && Date.parse(b.validTime.startTime) <= now && now < Date.parse(b.validTime.endTime))
    .sort((a, b) => Date.parse(b.publicationTime) - Date.parse(a.publicationTime))[0]
  if (!current) return null
  const levels = current.dangerRatings.map(r => LEVELS.indexOf(r.mainValue) + 1)
  const region = current.regions.find(r => r.regionID === id)?.name
  if (!region || !levels.length || levels.includes(0)) return null
  return {
    ...source, region, publishedAt: current.publicationTime,
    from: current.validTime.startTime, until: current.validTime.endTime, maximum: Math.max(...levels),
  }
}

export function foreignAvalanche(lat: number, lon: number): Promise<ForeignAvalancheReport | null> {
  return withTimeout(lookup(lat, lon), 4000, 'EAWS').catch(() => null)
}
