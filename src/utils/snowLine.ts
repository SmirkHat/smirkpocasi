import { DEFAULT_TIME_ZONE, dayKey } from './hourlyForecast'
import { CHMI_CREDIT, isStillSafe, stamp, when, type MountainStation, type SafeHint } from './mountainText'
import type { QuietLine } from './quietLines'

export type SnowReport = SafeHint & {
  measuredAt: string
  /** The first station speaks for the place itself. Otherwise they are trips, the closest first. */
  isHere: boolean
  stations: Array<MountainStation & { cm: number; change: number | null }>
}

const HOUR_MS = 60 * 60 * 1000
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: DEFAULT_TIME_ZONE })

function capitalize(text: string) {
  return text[0].toUpperCase() + text.slice(1)
}

function signed(cm: number) {
  return `${cm > 0 ? '+' : '−'}${Math.abs(cm)} cm`
}

/** Yesterday's morning still says something, the one before no longer does. */
const SNOW_OLD_AFTER_MS = 36 * HOUR_MS
/** It rose this much between two mornings on 4 % of winter days. */
const NEW_SNOW_CM = 5
/** When people decide about the weekend. Any day would mean half of all winter days with the same line. */
const TRIP_DAYS = ['Fri', 'Sat']

/**
 * Snow at a mountain place whenever it lies there. Everywhere else only with a reason: fresh snow, or a weekend coming.
 */
export function snowLine(report: SnowReport | null | undefined, now: number): QuietLine | null {
  if (!report || !isStillSafe(report, now) || now - Date.parse(report.measuredAt) > SNOW_OLD_AFTER_MS) return null
  const { stations, isHere, measuredAt } = report
  const isToday = dayKey(new Date(measuredAt), DEFAULT_TIME_ZONE) === dayKey(new Date(now), DEFAULT_TIME_ZONE)
  const hasFreshSnow = ({ change }: { change: number | null }) => isToday && change !== null && change >= NEW_SNOW_CM
  const fresh = stations.find(hasFreshSnow)
  if (!isHere && !fresh && !TRIP_DAYS.includes(WEEKDAY.format(new Date(now)))) return null

  const station = isHere ? stations[0] : (fresh ?? stations[0])
  return {
    kind: 'snow',
    text: hasFreshSnow(station)
      ? `${capitalize(station.where)} přibylo ${station.change} cm sněhu, leží ${station.cm} cm.`
      : `${capitalize(station.where)} leží ${station.cm} cm sněhu (${when(measuredAt, now)}).`,
    details: {
      rows: stations.map(({ name, elevation, distanceKm, cm, change }) => ({
        name,
        note: [`${elevation} m`, distanceKm > 1 ? `${distanceKm} km odsud` : null, change ? `za den ${signed(change)}` : null].filter(Boolean).join(', '),
        value: `${cm} cm`,
      })),
      credit: { text: `Měřeno ${stamp(measuredAt)}, ${CHMI_CREDIT}`, url: 'https://www.chmi.cz/namerena-data/data-z-mericich-stanic/vyska-snehu' },
    },
  }
}
