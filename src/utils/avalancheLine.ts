import { stamp, when } from './mountainText'
import type { QuietLine } from './quietLines'

export type AvalancheReport = {
  region: string
  url: string
  /** 1 to 5; 0 when the bulletin gives none. */
  level: number
  publishedAt: string
  validUntil: string
  text: string
}

/**
 * The text is a work of its own inside the page: shown whole and unchanged, with author, source and the address of its
 * licence, and never stored in this repository. Shortening or rewording it would put the result under the same licence.
 */
const LICENCE = 'licence CC BY-SA 4.0 (creativecommons.org/licenses/by-sa/4.0)'
const AVALANCHE_NAMES = ['nízké', 'mírné', 'značné', 'vysoké', 'velmi vysoké']

/** Only what Horská služba published, with its time, and never past the end of its validity. */
export function avalancheLine(report: AvalancheReport | null | undefined, now: number): QuietLine | null {
  if (!report || !AVALANCHE_NAMES[report.level - 1] || !(Date.parse(report.validUntil) > now)) return null
  const { region, level, publishedAt, validUntil, text, url } = report
  return {
    kind: 'avalanche',
    text: `${region}: lavinový stupeň ${level} z 5 (Horská služba, ${when(publishedAt, now)}).`,
    details: {
      rows: [{ name: `${level}. stupeň z 5`, value: AVALANCHE_NAMES[level - 1] }],
      quote: text || undefined,
      credit: { text: `Horská služba ČR, vydáno ${stamp(publishedAt)}, platí do ${stamp(validUntil)}. Text beze změny, ${LICENCE}`, url },
    },
  }
}
