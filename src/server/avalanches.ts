import AVALANCHE_BORDERS from '../../data/avalanche-regions.json'
import type { AvalancheReport } from '../utils/avalancheLine'
import { pragueDayKey } from '../utils/hourlyForecast'
import { createDataset } from './dataset'
import type { Place, Station } from './mountains'

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

const AVALANCHE_BASE = 'https://static.avalanche.report/eaws_bulletins/'
/** Beskydy (CZ-07) are left out on purpose: their bulletin says "no snow" while its text warns of slabs. */
const AVALANCHE_REGIONS = {
  'CZ-04': { name: 'Krkonoše', url: 'https://www.horskasluzba.cz/cz/pocasi-na-horach/lavinova-predpoved/krkonose' },
  'CZ-06': { name: 'Jeseníky', url: 'https://www.horskasluzba.cz/cz/pocasi-na-horach/lavinova-predpoved/jeseniky' },
} as const
const AVALANCHE_LEVELS = ['low', 'moderate', 'considerable', 'high', 'very_high']
/** The official region Jeseníky reaches down to Šumperk at 315 m. */
const IN_THE_MOUNTAINS_FROM_METERS = 500
/** From this level on people below the mountains should know as well, because they go there. */
const AVALANCHE_NEARBY = { km: 10, fromLevel: 3 }

/**
 * The borders are simplified, and they end on the ridge where the mountains go on into Poland: the summit of Sněžka lies
 * 21 m outside, Harrachov 100 m.
 */
const BORDER_TOLERANCE_KM = 1.5

type RegionId = keyof typeof AVALANCHE_REGIONS
export type Bulletins = Partial<Record<RegionId, Omit<AvalancheReport, 'region' | 'url'>>>

/** A day can hold a corrected bulletin next to the first one, so the one published last counts. */
export function readBulletins(file: any): Bulletins {
  const bulletins: Bulletins = {}
  for (const { regions, dangerRatings, publicationTime, validTime, avalancheActivity } of file?.bulletins ?? []) {
    const level = Math.max(0, ...(dangerRatings ?? []).map(({ mainValue }) => AVALANCHE_LEVELS.indexOf(mainValue) + 1))
    for (const { regionID } of regions ?? []) {
      if (!(regionID in AVALANCHE_REGIONS)) continue
      const known = bulletins[regionID as RegionId]
      if (known && Date.parse(known.publishedAt) >= Date.parse(publicationTime)) continue
      bulletins[regionID as RegionId] = { level, publishedAt: publicationTime, validUntil: validTime?.endTime, text: String(avalancheActivity?.comment ?? '').trim() }
    }
  }
  return bulletins
}

export const avalancheBulletins = createDataset<Bulletins>({
  ttlMs: 30 * MINUTE_MS,
  // A bulletin carries its own end, so an older copy never shows for too long.
  keepOnErrorMs: DAY_MS,
  load: async (_previous, signal) => {
    const read = async (day: string) => {
      const response = await fetch(`${AVALANCHE_BASE}${day}/${day}-CZ.json`, { signal })
      if (response.status === 404) return {}
      if (!response.ok) throw new Error(`Avalanche bulletins ${response.status}`)
      return readBulletins(await response.json())
    }
    const now = Date.now()
    const [today, yesterday] = await Promise.all([read(pragueDayKey(new Date(now))), read(pragueDayKey(new Date(now - DAY_MS)))])
    return { ...yesterday, ...today }
  },
})

const KM_PER_DEGREE = { lat: 111.2, lon: 71.5 }

function kmOutside({ lat, lon }: { lat: number; lon: number }, border: number[][]) {
  let inside = false
  let nearest = Infinity
  border.forEach(([lon1, lat1], index) => {
    const [lon2, lat2] = border[(index + 1) % border.length]
    if (lat1 > lat !== lat2 > lat && lon < ((lon2 - lon1) * (lat - lat1)) / (lat2 - lat1) + lon1) inside = !inside
    const [ax, ay, bx, by] = [(lon1 - lon) * KM_PER_DEGREE.lon, (lat1 - lat) * KM_PER_DEGREE.lat, (lon2 - lon1) * KM_PER_DEGREE.lon, (lat2 - lat1) * KM_PER_DEGREE.lat]
    const along = Math.min(1, Math.max(0, -(ax * bx + ay * by) / (bx * bx + by * by || 1)))
    nearest = Math.min(nearest, Math.hypot(ax + along * bx, ay + along * by))
  })
  return inside ? 0 : nearest
}

function currentBulletin(bulletins: Bulletins, id: RegionId, now: number) {
  const bulletin = bulletins[id]
  return bulletin && bulletin.level > 0 && Date.parse(bulletin.validUntil) > now ? bulletin : null
}

export function avalancheNear(place: Place, bulletins: Bulletins, now: number): AvalancheReport | null {
  for (const id of Object.keys(AVALANCHE_REGIONS) as RegionId[]) {
    const bulletin = currentBulletin(bulletins, id, now)
    if (!bulletin) continue
    const km = kmOutside(place, AVALANCHE_BORDERS[id])
    const isInMountains = km <= BORDER_TOLERANCE_KM && place.elevation >= IN_THE_MOUNTAINS_FROM_METERS
    if (!isInMountains && !(km <= AVALANCHE_NEARBY.km && bulletin.level >= AVALANCHE_NEARBY.fromLevel)) continue
    return { region: AVALANCHE_REGIONS[id].name, url: AVALANCHE_REGIONS[id].url, ...bulletin }
  }
  return null
}

/**
 * Until when it is known that nobody is sent into avalanche danger by a hint about this station, in epoch ms. Null means
 * danger or no knowledge. A bulletin without a level is no all-clear: in November 2026 one came with 40 cm of new snow
 * carried by the wind. There is no exception for October either, when nobody publishes bulletins: silence costs 5 of 23
 * hints then.
 */
export function safeToOfferUntil(station: Station, bulletins: Bulletins, now: number): number | null {
  const range = (Object.keys(AVALANCHE_REGIONS) as RegionId[]).find((id) => kmOutside(station, AVALANCHE_BORDERS[id]) <= BORDER_TOLERANCE_KM)
  if (!range) return Infinity
  const bulletin = currentBulletin(bulletins, range, now)
  return bulletin && bulletin.level < AVALANCHE_NEARBY.fromLevel ? Date.parse(bulletin.validUntil) : null
}
