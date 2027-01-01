import { createFileRoute } from '@tanstack/react-router'
import basemapUrl from '@/assets/basemap/near.json?url'
import RadarPage from '@/pages/RadarPage'

export const Route = createFileRoute('/radar')({
  ssr: false,
  head: () => ({
    meta: [{ title: 'Radar | SmirkPočasí' }],
    links: [{ rel: 'preload', as: 'fetch', href: basemapUrl, crossOrigin: 'anonymous' }],
  }),
  component: RadarPage,
})
