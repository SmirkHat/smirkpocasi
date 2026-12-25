/**
 * Everything a quiet line may be about, the most important first. A new kind gets its place here and its icon in
 * `QuietLines.tsx`. ČHMÚ's warnings are not among them, because they stand in the banner above the whole page, also
 * before they start.
 */
const BY_IMPORTANCE = [
  // What can hurt or cost something.
  'river',
  'avalanche',
  'plants',
  // What is useful to know.
  'windscreen',
  // What is nice to know.
  'inversion',
  'snow',
  'season',
] as const
/** More would be a list to read instead of something to notice. */
const MAX_LINES = 2

/** What a tap on the line opens. */
export type QuietDetails = {
  rows?: Array<{ name: string; note?: string; value: string }>
  text?: string
  /** Somebody else's words, shown unchanged and apart from ours. */
  quote?: string
  credit: { text: string; url: string }
}

export type QuietLine = {
  kind: (typeof BY_IMPORTANCE)[number]
  /** About 40 characters fit on one line of a phone, 80 on two. */
  text: string
  details?: QuietDetails
}

/**
 * The few things worth noticing under the rain sentence. Every area offers its line or null, and on an ordinary day
 * all of them are null. Danger is only ever quoted here, with who says so and when; it is never our own calculation.
 */
export function pickQuietLines(offered: Array<QuietLine | null>): QuietLine[] {
  const rank = ({ kind }: QuietLine) => BY_IMPORTANCE.indexOf(kind)
  return offered
    .filter((line) => line !== null)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MAX_LINES)
}

/** Whether a line quotes a danger to people, so that nothing around it makes light of it. */
export function quotesDanger(lines: QuietLine[]) {
  return lines.some(({ kind }) => kind === 'river' || kind === 'avalanche')
}
