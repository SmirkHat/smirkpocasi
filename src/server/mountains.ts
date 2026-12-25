import { chmiReadings, chmiStations } from '../../handlers/chmi'
import type { AvalancheReport } from '../utils/avalancheLine'
import type { SunReport } from '../utils/inversionLine'
import type { SnowReport } from '../utils/snowLine'
import { avalancheBulletins, avalancheNear, safeToOfferUntil } from './avalanches'
import { snowDepths, snowNear } from './snowDepth'
import { sunAbove, sunshine, type Sky } from './sunAbove'

export type Station = { id: string; lat: number; lon: number; elevation: number }
export type Place = { lat: number; lon: number; elevation: number }
/** Until when a hint about a station is known to be safe, in epoch ms, or null when it must not be given at all. */
export type SafeUntil = (station: Station) => number | null
export type MountainReport = { avalanche: AvalancheReport | null; sun: SunReport | null; snow: SnowReport | null }

function monthOf(now: number) {
  return new Date(now).getUTCMonth() + 1
}

const isSnowSeason = (now: number) => monthOf(now) >= 11 || monthOf(now) <= 4
/** The rule for sun above the clouds was only checked from October to March, and only daylight matters. */
const isSunTime = (now: number) => (monthOf(now) >= 10 || monthOf(now) <= 3) && new Date(now).getUTCHours() >= 7 && new Date(now).getUTCHours() < 16

/** Kept ready by the health check. Out of season nobody is asked. */
export function keepMountainsFresh(now = Date.now()) {
  if (isSnowSeason(now)) {
    snowDepths.refreshAhead()
    avalancheBulletins.refreshAhead()
  }
  if (isSunTime(now)) sunshine.refreshAhead()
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

type Loaded<Source extends { atHand: () => unknown }> = ReturnType<Source['atHand']>

function mountainData(
  now: number,
  list: Loaded<typeof chmiStations>,
  snow: Loaded<typeof snowDepths>,
  bulletins: Loaded<typeof avalancheBulletins>,
  sun: Loaded<typeof sunshine>,
  readings: Loaded<typeof chmiReadings>,
) {
  const stations = (list?.stations ?? []).filter(({ elevation }) => Number.isFinite(elevation)) as Station[]
  return { now, stations, snow, bulletins: bulletins ?? {}, sun, temperatures: readings?.temperature ?? null }
}

/** Everything the mountains need, as far as it is in memory. It starts with the rest of the page. */
export async function mountainFiles(now = Date.now()) {
  const inSnowSeason = isSnowSeason(now)
  const inSunTime = isSunTime(now)
  if (!inSnowSeason && !inSunTime) return null
  const [list, snow, bulletins, sun, readings] = await Promise.all([
    readyOrNothing(chmiStations.current()),
    inSnowSeason ? readyOrNothing(snowDepths.current()) : null,
    inSnowSeason ? readyOrNothing(avalancheBulletins.current()) : null,
    inSunTime ? readyOrNothing(sunshine.current()) : null,
    inSunTime ? readyOrNothing(chmiReadings.current()) : null,
  ])
  return mountainData(now, list, snow, bulletins, sun, readings)
}

/** The same without the short wait. */
export function mountainFilesAtHand(now = Date.now()) {
  const inSnowSeason = isSnowSeason(now)
  const inSunTime = isSunTime(now)
  if (!inSnowSeason && !inSunTime) return null
  return mountainData(
    now,
    chmiStations.atHand(),
    inSnowSeason ? snowDepths.atHand() : null,
    inSnowSeason ? avalancheBulletins.atHand() : null,
    inSunTime ? sunshine.atHand() : null,
    inSunTime ? chmiReadings.atHand() : null,
  )
}

/** What the mountains around a place have to say in winter, or null. `sky` is what the page shows for the place. */
export function mountainReport(
  files: Awaited<ReturnType<typeof mountainFiles>>,
  place: { lat: number; lon: number; elevation?: number | null },
  sky: Sky,
): MountainReport | null {
  if (!files || !Number.isFinite(place.elevation)) return null
  const { now, stations, snow, bulletins, sun, temperatures } = files
  const at = place as Place
  const safeUntil: SafeUntil = (station) => safeToOfferUntil(station, bulletins, now)
  const report = {
    avalanche: avalancheNear(at, bulletins, now),
    sun: sun && temperatures && sunAbove(at, sky, stations, sun, temperatures, now, safeUntil),
    snow: snow && snowNear(at, stations, snow, safeUntil),
  }
  return report.avalanche || report.sun || report.snow ? report : null
}
