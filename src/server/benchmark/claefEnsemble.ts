import { distanceMeters } from '../../utils/locationPolicy'
import { createDataset } from '../dataset'
import { STATIONS } from './config'

const URL = 'https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/ensemble-v2-1h-1km'
/** Longer than a slot takes, shorter than the gap to the next one. */
const KEEP_FOR_A_SLOT_MS = 2 * 60 * 60 * 1000
const MAX_GRID_DISTANCE_M = 2000

export const PERCENTILES = ['p10', 'p50', 'p90'] as const
export type Percentile = (typeof PERCENTILES)[number]

type Feature = { geometry: { coordinates: [number, number] }; properties: { parameters: Record<string, { data: (number | null)[] }> } }
type Answer = { timestamps: string[]; features: Feature[] }
type Steps = { time: string; temperature: number | null }[]

/** Places come back in the order they were asked for, moved to the closest point of the grid. */
export function parseEnsemble({ timestamps, features }: Answer) {
  if (features?.length !== STATIONS.length) throw new Error('Unexpected GeoSphere ensemble.')
  return new Map(
    STATIONS.map((station, index) => {
      const { geometry, properties } = features[index]
      const [lon, lat] = geometry.coordinates
      if (distanceMeters(station, { lat, lon }) > MAX_GRID_DISTANCE_M) throw new Error('GeoSphere ensemble mixed up the places.')
      const steps = (percentile: Percentile): Steps =>
        timestamps.map((time, hour) => ({
          time: new Date(time).toISOString(),
          temperature: properties.parameters[`2t_${percentile}`].data[hour] ?? null,
        }))
      return [station.id, { p10: steps('p10'), p50: steps('p50'), p90: steps('p90') }]
    }),
  )
}

/** One request for all stations, because GeoSphere allows 240 an hour. */
const ensemble = createDataset<ReturnType<typeof parseEnsemble>>({
  ttlMs: KEEP_FOR_A_SLOT_MS,
  load: async (_previous, signal) => {
    const params = new URLSearchParams({ parameters: PERCENTILES.map((percentile) => `2t_${percentile}`).join(','), output_format: 'geojson' })
    for (const { lat, lon } of STATIONS) params.append('lat_lon', `${lat},${lon}`)
    const response = await fetch(`${URL}?${params}`, { signal })
    if (!response.ok) throw new Error(`GeoSphere ensemble: ${response.status}`)
    return parseEnsemble(await response.json())
  },
})

/** The 1 km ensemble of GeoSphere Austria: temperature that 10, 50 or 90 % of its 17 runs stay below, up to 60 hours ahead. */
export async function fetchClaefPercentile(stationId: string, percentile: Percentile) {
  const steps = (await ensemble.current()).get(stationId)?.[percentile]
  if (!steps) throw new Error(`No GeoSphere ensemble for ${stationId}.`)
  return { steps }
}
