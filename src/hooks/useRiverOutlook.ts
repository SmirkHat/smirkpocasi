import { useEffect, useState } from 'react'
import { apiUrl } from '../lib/apiBase'
import type { FlowPoint } from '../server/riverOutlook'

export function useRiverOutlook(stationId: string) {
  const [outlook, setOutlook] = useState<{ id: string; points: FlowPoint[] }>()
  useEffect(() => {
    const controller = new AbortController()
    async function read() {
      const url = apiUrl('/api/river-outlook?station=' + encodeURIComponent(stationId))
      try {
        const response = await fetch(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]) })
        const points = response.ok ? await response.json() : null
        if (!controller.signal.aborted) setOutlook({ id: stationId, points: Array.isArray(points) ? points : [] })
      } catch {
        if (!controller.signal.aborted) setOutlook({ id: stationId, points: [] })
      }
    }
    void read()
    return () => controller.abort()
  }, [stationId])
  return outlook?.id === stationId ? outlook.points : undefined
}
