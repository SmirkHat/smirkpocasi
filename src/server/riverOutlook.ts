import gauges from '../../data/geoglows-reaches.json'
import { createDataset } from './dataset'
import { corsHeaders } from './adaptVercelHandler'

const HOUR = 3_600_000
type Gauge = { objID: string; river: string; lat: number; lon: number }
type FlowRun = {
  metadata: { river_id: number; start_date: string; units: { short: string } }
  datetime: string[]
  flow_25p: (number | string)[]
  flow_med: (number | string)[]
  flow_75p: (number | string)[]
}
export type FlowPoint = { time: number; low: number; median: number; high: number }

function mappedGauge(id: string) {
  return Object.hasOwn(gauges, id) ? gauges[id as keyof typeof gauges] : null
}

export function hasFlowOutlook(station: Gauge) {
  const match = mappedGauge(station.objID)
  return !!match && station.river === match.river &&
    Math.abs(station.lat - match.lat) < 0.00001 && Math.abs(station.lon - match.lon) < 0.00001
}

export function readOutlook(raw: FlowRun, reach: number, now: number): FlowPoint[] {
  const meta = raw?.metadata
  const age = now - Date.parse(meta?.start_date)
  if (meta?.river_id !== reach || meta.units?.short !== 'cms' || !(age >= 0 && age < 48 * HOUR)) return []
  if (![raw.datetime, raw.flow_25p, raw.flow_med, raw.flow_75p].every(Array.isArray)) return []
  const points: FlowPoint[] = []
  for (const [i, stamp] of raw.datetime.entries()) {
    const time = Date.parse(stamp)
    if (!(time > now && time <= now + 72 * HOUR) || time % (24 * HOUR) !== 12 * HOUR) continue
    // Empty strings between three-hourly samples must never become zero discharge.
    const [low, median, high] = [raw.flow_25p[i], raw.flow_med[i], raw.flow_75p[i]]
    if (typeof low !== 'number' || typeof median !== 'number' || typeof high !== 'number') continue
    if (![low, median, high].every(Number.isFinite) || low < 0 || low > median || median > high) continue
    if (!points.some(point => point.time === time)) points.push({ time, low, median, high })
  }
  return points.sort((a, b) => a.time - b.time)
}

function flowFeed(reach: number) {
  return createDataset<FlowRun>({
    ttlMs: 3 * HOUR,
    keepOnErrorMs: 24 * HOUR,
    async load(_, signal) {
      const response = await fetch(`https://geoglows.ecmwf.int/api/v2/forecaststats/${reach}?format=json`, { signal })
      if (!response.ok) throw new Error('GEOGLOWS unavailable')
      const data = await response.json()
      if (!readOutlook(data, reach, Date.now()).length) throw new Error('No current GEOGLOWS samples')
      return data
    },
  })
}

const feeds = new Map<number, ReturnType<typeof flowFeed>>()

export async function riverOutlook(request: Request) {
  const headers = { ...corsHeaders(request), 'Cache-Control': 'no-store' }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  const station = mappedGauge(new URL(request.url).searchParams.get('station') ?? '')
  if (!station) return new Response(null, { status: 404, headers })
  const { reach } = station
  try {
    const feed = feeds.get(reach) ?? flowFeed(reach)
    feeds.set(reach, feed)
    const data = await feed.current()
    const now = Date.now()
    const points = readOutlook(data, reach, now)
    if (!points.length) return new Response(null, { status: 503, headers })
    const expires = Math.min(points[0].time, Date.parse(data.metadata.start_date) + 48 * HOUR)
    const seconds = Math.min(600, Math.floor((expires - now) / 1000))
    return Response.json(points, { headers: { ...headers, 'Cache-Control': `public, max-age=${seconds}` } })
  } catch {
    return new Response(null, { status: 502, headers })
  }
}
