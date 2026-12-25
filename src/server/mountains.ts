import { chmiStations } from '../../handlers/chmi'
import type { SnowReport } from '../utils/snowLine'
import { snowDepths, snowNear } from './snowDepth'

export type Station = { id: string; lat: number; lon: number; elevation: number }
export type Place = { lat: number; lon: number; elevation: number }
export type MountainReport = { snow: SnowReport | null }

function monthOf(now: number) {
  return new Date(now).getUTCMonth() + 1
}

const isSnowSeason = (now: number) => monthOf(now) >= 11 || monthOf(now) <= 4

/** Kept ready by the health check. Out of season nobody is asked. */
export function keepMountainsFresh(now = Date.now()) {
  if (isSnowSeason(now)) snowDepths.refreshAhead()
}

/** These files only add a line, so the page hardly waits for them. A server that has just started goes without. */
const WAIT_MS = 300

async function readyOrNothing<T>(pending: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const patience = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, WAIT_MS, null)
  })
  const result = await Promise.race([pending.catch(() => null), patience])
  clearTimeout(timer)
  return result
}

/** Everything the mountains need, as far as it is in memory. It starts with the rest of the page. */
export async function mountainFiles(now = Date.now()) {
  if (!isSnowSeason(now)) return null
  const [list, snow] = await Promise.all([readyOrNothing(chmiStations.current()), readyOrNothing(snowDepths.current())])
  const stations = (list?.stations ?? []).filter(({ elevation }) => Number.isFinite(elevation)) as Station[]
  return { stations, snow }
}

/** What the mountains around a place have to say in winter, or null. */
export function mountainReport(
  files: Awaited<ReturnType<typeof mountainFiles>>,
  place: { lat: number; lon: number; elevation?: number | null },
): MountainReport | null {
  if (!files?.snow || !Number.isFinite(place.elevation)) return null
  const snow = snowNear(place as Place, files.stations, files.snow)
  return snow && { snow }
}
