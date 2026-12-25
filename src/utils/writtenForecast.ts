import { DEFAULT_TIME_ZONE, dayKey } from './hourlyForecast'

/** Words of ČHMÚ's meteorologists about one day or night. */
export type WrittenForecast = {
  /** With its preposition: "pro Prahu". */
  place: string
  from: string
  to: string
  issuedAt: string
  headline: string
  text: string
}

const keyOf = (ms: number) => dayKey(new Date(ms), DEFAULT_TIME_ZONE)

export function isAboutNight({ from, to }: WrittenForecast) {
  return keyOf(Date.parse(from)) !== keyOf(Date.parse(to) - 1)
}

/**
 * The words that belong to one day of the list. A night belongs to the day it starts in, and once midnight has passed
 * to the day that has begun. Of those that already run only the latest is left: in the evening it is the night that matters.
 */
export function wordsForDay(texts: WrittenForecast[], day: string, now: number) {
  const ahead = texts.filter(({ to }) => Date.parse(to) > now)
  const running = ahead.filter(({ from }) => Date.parse(from) <= now)
  const today = keyOf(now)
  return ahead.filter((words) => {
    if (running.includes(words) && words !== running.at(-1)) return false
    const start = keyOf(Date.parse(words.from))
    return (start < today ? today : start) === day
  })
}
