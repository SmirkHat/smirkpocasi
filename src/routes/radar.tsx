import { createFileRoute } from '@tanstack/react-router'
import RadarPage from '@/pages/RadarPage'

export const Route = createFileRoute('/radar')({
  ssr: false,
  head: () => ({
    meta: [{ title: 'Radar | SmirkPočasí' }],
    links: [{ rel: 'preconnect', href: 'https://tile.openstreetmap.org' }],
  }),
  component: RadarPage,
})
