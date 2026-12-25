import { formatClock } from './formatters'
import { DEFAULT_TIME_ZONE } from './hourlyForecast'
import { CHMI_CREDIT, isStillSafe, type MountainStation, type SafeHint } from './mountainText'
import type { QuietLine } from './quietLines'

export type SunReport = MountainStation & SafeHint & { temperature: number; measuredAt: string }

/** The readings are up to 40 minutes old when they arrive. A page left open must not send anyone to a sun of the morning. */
const SUN_OLD_AFTER_MS = 60 * 60 * 1000
/** There, some sun, and back. A warning that starts later does not concern the trip. */
const TRIP_MS = 6 * 60 * 60 * 1000

type Warning = { onset?: string | null }

export function inversionLine(report: SunReport | null | undefined, now: number, warnings: Warning[] = []): QuietLine | null {
  if (!report || !isStillSafe(report, now) || now - Date.parse(report.measuredAt) > SUN_OLD_AFTER_MS) return null
  // ČHMÚ warns of ice, wind or fog, which is no day to advertise a drive.
  if (warnings.some(({ onset }) => !onset || Date.parse(onset) < now + TRIP_MS)) return null
  const { name, where, elevation, distanceKm, temperature, measuredAt } = report
  return {
    kind: 'inversion',
    text: `Dole je zataženo, ${where} svítí slunce.`,
    details: {
      rows: [{ name, note: `${elevation} m, ${distanceKm} km odsud`, value: `${Math.round(temperature)}°`.replace('-', '−') }],
      text: `Slunce tam svítilo celou hodinu do ${formatClock(measuredAt, DEFAULT_TIME_ZONE)}. Je to měření, ne předpověď: v podobných dnech svítilo ještě za hodinu asi v 9 případech z 10, za dvě hodiny ve 3 ze 4.`,
      credit: { text: CHMI_CREDIT, url: 'https://www.chmi.cz/namerena-data/data-z-mericich-stanic/slunecni-svit' },
    },
  }
}
