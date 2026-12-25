/**
 * Rain that fell at a place in each of the last 24 hours, the oldest first. ČHMÚ joins its radar with gauges, so this is
 * measured, but not by an instrument at the place: over a day with 7 mm it was 0.8 mm off next to a gauge. The forecast
 * for the same hours was 2.2 mm off. Null is an hour without a sum.
 */
export type FallenRain = {
  /** End of the last hour. */
  until: string
  hourlyMm: (number | null)[]
}
