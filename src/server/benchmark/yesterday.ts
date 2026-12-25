import { DEFAULT_TIME_ZONE, dayKey } from '../../utils/hourlyForecast'
import { parsePragueTime } from '../../utils/weatherMath'
import { COMPARED_HOUR, previousDay, type YesterdayCheck } from '../../utils/yesterdayCheck'
import { RAIN_WINDOW_HOURS, SOURCE_CONSENSUS_OPEN, STATIONS } from './config'
import { observedRainWindow } from './scoring'
import type { BenchmarkDb } from './store'
import type { HourlyObservation } from './truth'

const SECONDS_PER_HOUR = 3600
const KM_PER_DEGREE = 111.2
/** The line names its station, but one farther away says nothing about this place. */
const MAX_STATION_KM = 50
/** Two windows of six hours, 8:00 to 20:00: the hours people are out. */
const RAIN_WINDOW_ENDS = [14, 20]
/** The evening before, 19:20 UTC. An older snapshot would be a forecast for two days ahead. */
const MAX_LEAD_TO_MIDNIGHT_SECONDS = 6 * SECONDS_PER_HOUR

function nearestStation(lat: number, lon: number) {
  const distanceKm = (station: (typeof STATIONS)[number]) =>
    Math.hypot(station.lat - lat, (station.lon - lon) * Math.cos((lat * Math.PI) / 180)) * KM_PER_DEGREE
  const [nearest] = [...STATIONS].sort((a, b) => distanceKm(a) - distanceKm(b))
  return distanceKm(nearest) <= MAX_STATION_KM ? nearest : null
}

function sumOrNull(values: Array<number | null | undefined>) {
  return values.every((value) => value != null) ? values.reduce<number>((sum, value) => sum + value!, 0) : null
}

/** What the consensus said the evening before about yesterday, next to what the nearest station then measured. */
export function yesterdayCheck(db: BenchmarkDb, { lat, lon }: { lat: number; lon: number }, nowMs: number): YesterdayCheck | null {
  const station = nearestStation(lat, lon)
  if (!station) return null

  const date = previousDay(dayKey(new Date(nowMs), DEFAULT_TIME_ZONE))
  const at = (hour: number) => parsePragueTime(`${date}T${String(hour).padStart(2, '0')}:00`).getTime() / 1000
  const { issued } = db
    .prepare('SELECT MAX(issued) AS issued FROM forecast WHERE station = ? AND source = ? AND issued BETWEEN ? AND ?')
    .get(station.id, SOURCE_CONSENSUS_OPEN, at(0) - MAX_LEAD_TO_MIDNIGHT_SECONDS, at(0)) as { issued: number | null }
  if (issued === null) return null

  const span = [at(RAIN_WINDOW_ENDS[0]) - RAIN_WINDOW_HOURS * SECONDS_PER_HOUR, at(RAIN_WINDOW_ENDS[1])]
  const forecasts = db
    .prepare('SELECT valid, temperature, wind, rain FROM forecast WHERE station = ? AND source = ? AND issued = ? AND valid BETWEEN ? AND ?')
    .all(station.id, SOURCE_CONSENSUS_OPEN, issued, ...span) as unknown as (HourlyObservation & { valid: number })[]
  const observations = db
    .prepare('SELECT valid, temperature, wind, rain FROM observation WHERE station = ? AND valid BETWEEN ? AND ?')
    .all(station.id, ...span) as unknown as (HourlyObservation & { valid: number })[]
  const forecastAt = new Map(forecasts.map((row) => [row.valid, row]))
  const observationAt = new Map(observations.map((row) => [row.valid, row]))

  const forecast = forecastAt.get(at(COMPARED_HOUR))?.temperature
  const measured = observationAt.get(at(COMPARED_HOUR))?.temperature
  if (forecast == null || measured == null) return null
  return {
    date,
    station: station.name.replace(/ \(SK\)$/, ''),
    temperature: { forecast, measured },
    rain: {
      forecast: sumOrNull(RAIN_WINDOW_ENDS.map((hour) => forecastAt.get(at(hour))?.rain)),
      measured: sumOrNull(RAIN_WINDOW_ENDS.map((hour) => observedRainWindow((valid) => observationAt.get(valid), at(hour)))),
    },
  }
}
