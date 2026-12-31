import { createFileRoute } from '@tanstack/react-router'
import { waqiTile } from '../../../handlers/chmi-aqi-map'

export const Route = createFileRoute('/api/waqi-tile')({
  server: { handlers: { GET: waqiTile } },
})
