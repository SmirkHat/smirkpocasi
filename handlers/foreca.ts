export function forecaProbabilities(data: unknown) {
  const hours = new Map<number, number>()
  if (!data || typeof data !== 'object' || !('forecast' in data) || !Array.isArray(data.forecast)) return hours
  for (const hour of data.forecast) {
    const time = hour?.time
    const percent = hour?.precipProb
    if (typeof time !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(time)) continue
    if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0 || percent > 100) continue
    const end = Date.parse(time) / 1000
    if (end % 3600 === 0) hours.set(end, percent)
  }
  return hours
}

/** Server-only. Enable only under a licence covering storage and publication of aggregate scores. */
export async function fetchForecaProbabilities({ lon, lat }: { lon: number; lat: number }) {
  const key = process.env.FORECA_API_KEY?.trim()
  if (process.env.FORECA_BENCHMARK_ENABLED !== '1' || !key) return null
  const url = `https://weatherapi.foreca.net/api/v1/forecast/hourly/${lon},${lat}?periods=169&tz=UTC`
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
  })
  if (!response.ok) throw new Error('Foreca request failed')
  const hours = forecaProbabilities(await response.json())
  if (!hours.size) throw new Error('Foreca sent no probabilities')
  return hours
}
