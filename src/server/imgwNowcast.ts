import { expiresAfter, sharedRun } from './sharedRuns'

const MINUTE = 60_000
type Step = { minutesAhead: number; status: string; mmhApprox: number | null }

function rainRate(step: Step) {
  if (step.status === 'NONE' && (step.mmhApprox == null || step.mmhApprox === 0)) return 0
  if (!['RAINING_NOW', 'RAIN_EXPECTED'].includes(step.status)) return null
  return Number.isFinite(step.mmhApprox) && step.mmhApprox > 0 ? step.mmhApprox : null
}

export function parseImgwRain(raw: any, now: number) {
  const time = Date.parse(raw?.radarTimestamp)
  const age = now - time
  if (raw?.diagnostics?.withinCoverage !== true || raw.stale !== false || !(age >= 0 && age < 20 * MINUTE)) return null
  const forecast = Array.isArray(raw.forecast) ? raw.forecast as Step[] : []
  const steps = [15, 30, 45, 60, 90, 120].flatMap(minutes => {
    const row = forecast.find(item => item?.minutesAhead === minutes)
    const rate = row && rainRate(row)
    if (rate == null || minutes * MINUTE <= age) return []
    return [{ time: time + minutes * MINUTE, rate }]
  })
  const rate = rainRate(raw)
  if (rate == null && !steps.length) return null
  return { time, rate, steps }
}

export async function imgwNowcast(place: { lat: number; lon: number }) {
  const { lat, lon } = place
  if (lat < 47 || lat > 56 || lon < 11 || lon > 28) return null
  const raw = await sharedRun('imgw-precipitation', place, async () => {
    const params = new URLSearchParams({ lat: lat.toFixed(2), lon: lon.toFixed(2) })
    const response = await fetch('https://opad-api.imgw.pl/api/v1/precipitation?' + params, { signal: AbortSignal.timeout(3500) })
    if (!response.ok) throw new Error('IMGW precipitation unavailable')
    return response.json()
  }, expiresAfter(4 * MINUTE))
  return parseImgwRain(raw, Date.now())
}
