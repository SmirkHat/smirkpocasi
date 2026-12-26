import { createDataset } from './dataset'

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
  const kp = Number(latest?.Kp)
  const rawTime = latest?.time_tag
  if (!Number.isFinite(kp) || !rawTime) throw new Error('NOAA SWPC latest Kp is invalid.')
  const observedAt = String(rawTime).endsWith('Z') ? String(rawTime) : `${String(rawTime)}Z`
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
