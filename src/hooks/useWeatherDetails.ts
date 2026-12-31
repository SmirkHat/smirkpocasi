import { useEffect, useState } from 'react'
import { apiUrl } from '../lib/apiBase'
import type { WeatherDetails } from '../../handlers/weatherDetails'

export function useWeatherDetails(lat: number, lon: number) {
  const [result, setResult] = useState<{ url: string; data: WeatherDetails | null }>()
  const [attempt, setAttempt] = useState(0)
  const url = apiUrl('/api/home?' + new URLSearchParams({ view: 'details', lat: String(lat), lon: String(lon) }))
  useEffect(() => {
    const controller = new AbortController()
    async function read() {
      try {
        const response = await fetch(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]) })
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!Array.isArray(data?.spread)) throw new Error()
        if (!controller.signal.aborted) setResult({ url, data })
      } catch {
        if (!controller.signal.aborted) setResult({ url, data: null })
      }
    }
    void read()
    const timer = setInterval(read, 5 * 60_000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [url, attempt])

  return {
    data: result?.url === url ? result.data : undefined,
    retry() {
      setResult(undefined)
      setAttempt(n => n + 1)
    },
  }
}
