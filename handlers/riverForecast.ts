type Row = { dt?: string; value?: number | null }
type Point = { t: string; v: number }

const HOUR_MS = 60 * 60 * 1000
const STEP_HOURS = 3

/*
 * Shares of the way from the drought limit to the first flood level, so that they fit a brook and the Elbe alike.
 * Measured on 9,300 forecasts of 2026: with a larger drift the rest of the forecast was off by 21 cm on average,
 * and the plain "it stays as it is" only by 13 cm. The top of an overtaken rise was off by 16 cm against 6 cm.
 */
const MAX_DRIFT = 0.15
const OVERTAKEN_BY = 0.05
const REAL_RISE = 0.01

function pointsOf(rows: Row[]): Point[] {
  return rows.flatMap(({ dt, value }) => (dt && value != null && Number.isFinite(Number(value)) ? [{ t: dt, v: Number(value) }] : []))
}

function highest(points: Point[]) {
  return points.reduce((top, point) => (point.v > top.v ? point : top))
}

function levelAt(points: Point[], time: number) {
  const next = points.findIndex((point) => Date.parse(point.t) >= time)
  if (next <= 0) return points[next === 0 ? 0 : points.length - 1].v
  const [before, after] = [points[next - 1], points[next]]
  const share = (time - Date.parse(before.t)) / (Date.parse(after.t) - Date.parse(before.t))
  return before.v + share * (after.v - before.v)
}

/** False once the river went its own way, or stands well above the top of a rise that the forecast still expects. */
function stillHolds(expected: number, peak: number, measured: number, range: number) {
  const overtaken = peak - expected >= REAL_RISE * range && measured - peak > OVERTAKEN_BY * range
  return !overtaken && Math.abs(measured - expected) <= MAX_DRIFT * range
}

function thinned(points: Point[], peak: Point) {
  return points.filter((point, index) => index % STEP_HOURS === 0 || point === peak || index === points.length - 1)
}

/** Highest value that a forecast series still expects. */
export function highestAhead(rows: Row[], now = Date.now()) {
  const ahead = pointsOf(rows).filter((point) => Date.parse(point.t) > now)
  return ahead.length ? highest(ahead) : null
}

/**
 * ČHMÚ's own water level forecast from the next hour on, or null when it has run out or the river does not follow it.
 * Without a flood limit nobody can say how far is too far, so there is none for such a gauge.
 */
export function heightForecast(
  rows: Row[],
  reading: { time: string | null; height: number | null },
  limits: { dry?: number | null; spa1?: number | null } | undefined,
  now = Date.now(),
) {
  const points = pointsOf(rows)
  const ahead = points.filter((point) => Date.parse(point.t) > now)
  if (!ahead.length || reading.height == null || !reading.time || limits?.spa1 == null) return null

  const peak = highest(ahead)
  const expected = levelAt(points, Date.parse(reading.time))
  if (!stillHolds(expected, peak.v, reading.height, limits.spa1 - (limits.dry ?? 0))) return null
  return { issuedAt: points[0].t, peak, points: thinned(ahead, peak) }
}
