import { fetchFrenchPoint, fetchMeteopressPoint, frenchPointEnabled, meteopressEnabled } from '../../../handlers/pointForecasts'
import { fetchMosmix } from '../mosmix'
import { fetchClaefPercentile } from './claefEnsemble'
import type { BenchmarkStation } from './config'

type Place = BenchmarkStation & { elevation: number }

type Candidate = {
  id: string
  name: string
  /** One edge of a range. Stored for the share of measurements inside it, but its own error means nothing. */
  isRangeEdge?: boolean
  enabledForLimitedSlot?: () => boolean
  fetch: (place: Place) => Promise<{ steps: unknown[] }>
}

/** DWD's own station stands within a few kilometres of every benchmark station that has one. */
const OWN_STATION_WITHIN_KM = 10

/**
 * Sources that visitors do not get yet, because no archive of their old forecasts exists to weigh them by. They are
 * stored next to the others and never enter a consensus.
 *
 * MOSMIX is corrected with the measurements of its stations, and the benchmark stands on the same ones. So the first
 * line shows it at its best and the second one what most places would get, a forecast from the stations around.
 */
export const CANDIDATE_SOURCES: Candidate[] = [
  { id: 'mosmix', name: 'DWD MOSMIX', fetch: (place) => fetchMosmix(place) },
  { id: 'mosmix_around', name: 'DWD MOSMIX z okolních stanic', fetch: (place) => fetchMosmix(place, { farther: OWN_STATION_WITHIN_KM }) },
  { id: 'claef_p50', name: 'GeoSphere C-LAEF ansámbl, střed', fetch: ({ id }) => fetchClaefPercentile(id, 'p50') },
  { id: 'claef_p10', name: 'GeoSphere C-LAEF ansámbl, 10 %', isRangeEdge: true, fetch: ({ id }) => fetchClaefPercentile(id, 'p10') },
  { id: 'claef_p90', name: 'GeoSphere C-LAEF ansámbl, 90 %', isRangeEdge: true, fetch: ({ id }) => fetchClaefPercentile(id, 'p90') },
  { id: 'meteofrance_point', name: 'Météo-France · bodová předpověď', fetch: fetchFrenchPoint, enabledForLimitedSlot: frenchPointEnabled },
  { id: 'meteopress_point', name: 'Meteopress · bodová předpověď', fetch: fetchMeteopressPoint, enabledForLimitedSlot: meteopressEnabled },
]

export const restrictedCandidateIds = CANDIDATE_SOURCES.filter((source) => source.enabledForLimitedSlot).map(({ id }) => id)

function candidate(id: string) {
  return CANDIDATE_SOURCES.find((source) => source.id === id)
}

export function isCandidateSource(id: string) {
  return candidate(id) !== undefined
}

export function isRangeEdge(id: string) {
  return candidate(id)?.isRangeEdge ?? false
}

export async function fetchCandidateValues(station: BenchmarkStation, elevation: number | undefined, limited = false) {
  const active = CANDIDATE_SOURCES.filter(({ enabledForLimitedSlot }) =>
    enabledForLimitedSlot ? limited && enabledForLimitedSlot() : Number.isFinite(elevation),
  )
  const place = { ...station, elevation: elevation ?? station.elevation }
  const settled = await Promise.allSettled(active.map(async ({ fetch }) => ({ raw: await fetch(place) })))
  return active.map(({ id, name }, index) => ({ provider: { id, name, weight: 1 }, result: settled[index] }))
}
