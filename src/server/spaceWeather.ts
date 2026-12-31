import { createDataset } from './dataset'
import { numberOrNull } from '../utils/weatherMath'

const SWPC_KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'
const TIMEOUT_MS = 4000

export type SpaceWeather = {
  kp: number
  observedAt: string
}

async function loadSpaceWeather(): Promise<SpaceWeather> {
  const response = await fetch(SWPC_KP_URL, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`NOAA SWPC responded with ${response.status}.`)
  const rows = await response.json()
  if (!Array.isArray(rows) || !rows.length) throw new Error('NOAA SWPC returned empty payload.')
  const latest = rows.at(-1)
  const kp = typeof latest?.Kp === 'number' || typeof latest?.Kp === 'string' ? numberOrNull(latest.Kp) : null
  const rawTime = latest?.time_tag
  if (kp == null || kp < 0 || kp > 9 || typeof rawTime !== 'string') throw new Error('NOAA SWPC latest Kp is invalid.')
  const observedAt = /(?:Z|[+-]\d\d:\d\d)$/.test(rawTime) ? rawTime : `${rawTime}Z`
  if (!Number.isFinite(Date.parse(observedAt))) throw new Error('NOAA SWPC observation time is invalid.')
  return { kp, observedAt }
}

const spaceWeatherFeed = createDataset({
  ttlMs: 30 * 60 * 1000,
  keepOnErrorMs: 2 * 60 * 60 * 1000,
  load: loadSpaceWeather,
})

/** Current planetary Kp index from NOAA SWPC (US public domain). Never blocks the page on outage. */
export async function currentSpaceWeather(): Promise<SpaceWeather | null> {
  try {
    return await spaceWeatherFeed.current()
  } catch {
    return spaceWeatherFeed.atHand()
  }
}

export function spaceWeatherAtHand(): SpaceWeather | null {
  return spaceWeatherFeed.atHand()
}
