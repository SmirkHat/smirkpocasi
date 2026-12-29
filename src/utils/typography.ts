/** The words a Czech line must not end with, also two in a row. Without a lookbehind, which Safari before 16.4 cannot read. */
const LONE_LETTERS = /(^|[^\p{L}\p{N}])((?:[ksvzouai] )+)(?=\S)/giu
/** "1. stupně" */
const ORDINAL = /(\d\.) (?=\p{Ll})/gu
const NUMBER_AND_WHAT_FOLLOWS = /(\d\.?) (?=\d+\.|%|°C|cm\b|km\b|km\/h|mm\b|m\b|h\b|m³)/gu

/** For sentences put together elsewhere: "v okolí", "97 km" and "29. 12." stay on one line each. */
export function keepTogether(text: string) {
  return text.replace(LONE_LETTERS, (_, before: string, letters: string) => before + letters.replaceAll(' ', '\u00a0')).replace(ORDINAL, '$1\u00a0').replace(NUMBER_AND_WHAT_FOLLOWS, '$1\u00a0')
}
