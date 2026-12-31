import { useEffect, useState } from 'react'
import { apiUrl } from '@/lib/apiBase'
import type { airQualityMap } from '../../handlers/chmi-aqi'

export type AirStation = Awaited<ReturnType<typeof airQualityMap>>[number]
type AirMap = { stations: AirStation[]; waqi: boolean }

export function useAirMap() {
  const [data, setData] = useState<AirMap | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(apiUrl('/api/air-quality'), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        })
        const body = await response.json()
        if (!controller.signal.aborted) {
          setData({ stations: response.ok && Array.isArray(body.stations) ? body.stations : [], waqi: body.waqi === true })
        }
      } catch {
        if (!controller.signal.aborted) setData({ stations: [], waqi: false })
      }
    }
    void load()
    const timer = setInterval(load, 600_000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [version])

  return { data, retry: () => setVersion((previous) => previous + 1) }
}
