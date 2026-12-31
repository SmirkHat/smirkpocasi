import { createFileRoute } from '@tanstack/react-router'
import { airMapResponse } from '../../../handlers/chmi-aqi-map'

export const Route = createFileRoute('/api/air-quality')({
  server: { handlers: { GET: airMapResponse } },
})
