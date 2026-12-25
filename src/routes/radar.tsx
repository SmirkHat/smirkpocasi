import { createFileRoute } from '@tanstack/react-router'
import { BASEMAP } from '@/config/basemap'
import RadarPage from '@/pages/RadarPage'

export const Route = createFileRoute('/radar')({
  ssr: false,
  head: () => ({
    meta: [{ title: 'Radar | SmirkPočasí' }],
    links: [{ rel: 'preconnect', href: BASEMAP.origin }],
  }),
  component: RadarPage,
})
