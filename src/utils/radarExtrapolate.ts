import type { RadarFrame } from './radarFrames'
import { timeoutSignal } from './untilAborted'

const FORECAST_LEADS_MIN = [10, 20, 30, 40, 50, 60]
const KM_PER_DEGREE = 111.32
const WIND_TIMEOUT_MS = 8000

export type RadarMotion = { latPerMin: number; lonPerMin: number }

/**
 * Showers drift roughly with the wind at 700 hPa, about 3 km up. Measured on radar pictures of ten places, it predicts
 * them as well as following the echoes from picture to picture does (see the rain nowcast in docs/), for one small request.
 * Null when the wind is not known: a picture that stands still would be a claim of its own.
 */
export async function estimateMotion(lat: number, lon: number): Promise<RadarMotion | null> {
  const query = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: 'wind_speed_700hPa,wind_direction_700hPa',
    forecast_hours: '1',
    timezone: 'UTC',
  })
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, { signal: timeoutSignal(WIND_TIMEOUT_MS) })
  if (!response.ok) return null
  const { hourly } = await response.json()
  const speedKmH = hourly?.wind_speed_700hPa?.[0]
  const fromDegrees = hourly?.wind_direction_700hPa?.[0]
  if (!Number.isFinite(speedKmH) || !Number.isFinite(fromDegrees)) return null

  // The direction says where the wind comes from; the rain goes the other way.
  const toward = ((fromDegrees + 180) * Math.PI) / 180
  const kmPerMin = speedKmH / 60
  return {
    latPerMin: (kmPerMin * Math.cos(toward)) / KM_PER_DEGREE,
    lonPerMin: (kmPerMin * Math.sin(toward)) / (KM_PER_DEGREE * Math.cos((lat * Math.PI) / 180)),
  }
}

/** The last measured frame, moved on for the next hour. */
export function moveFrame(last: RadarFrame, { latPerMin, lonPerMin }: RadarMotion): RadarFrame[] {
  return FORECAST_LEADS_MIN.map((lead) => ({
    ...last,
    id: `${last.id}+${lead}`,
    kind: 'nowcast',
    extrapolated: true,
    timeMs: last.timeMs + lead * 60_000,
    shiftLat: latPerMin * lead,
    shiftLon: lonPerMin * lead,
  }))
}
