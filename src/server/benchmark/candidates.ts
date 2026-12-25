import { fetchMosmix } from '../mosmix'
import type { BenchmarkStation } from './config'

type Place = { lat: number; lon: number; elevation: number }

/** DWD's own station stands within a few kilometres of every benchmark station that has one. */
const OWN_STATION_WITHIN_KM = 10

/**
 * Sources that visitors do not get yet, because no archive of their old forecasts exists to weigh them by. They are
 * stored next to the others and never enter a consensus.
 *
 * MOSMIX is corrected with the measurements of its stations, and the benchmark stands on the same ones. So the first
 * line shows it at its best and the second one what most places would get, a forecast from the stations around.
 */
export const CANDIDATE_SOURCES: { id: string; name: string; fetch: (place: Place) => Promise<{ steps: unknown[] }> }[] = [
  { id: 'mosmix', name: 'DWD MOSMIX', fetch: (place) => fetchMosmix(place) },
  { id: 'mosmix_around', name: 'DWD MOSMIX z okolních stanic', fetch: (place) => fetchMosmix(place, { farther: OWN_STATION_WITHIN_KM }) },
]

export function isCandidateSource(id: string) {
  return CANDIDATE_SOURCES.some((candidate) => candidate.id === id)
}

/** In the shape of `fetchProviderValues`. Without the altitude of the place a station forecast cannot be moved to it. */
export async function fetchCandidateValues(station: BenchmarkStation, elevation: number | undefined) {
  if (typeof elevation !== 'number') return []
  const settled = await Promise.allSettled(
    CANDIDATE_SOURCES.map(async ({ fetch }) => ({ raw: await fetch({ lat: station.lat, lon: station.lon, elevation }) })),
  )
  return CANDIDATE_SOURCES.map(({ id, name }, index) => ({ provider: { id, name, weight: 1 }, result: settled[index] }))
}
