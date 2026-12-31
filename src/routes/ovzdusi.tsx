import { createFileRoute } from '@tanstack/react-router'
import AirQualityPage from '@/pages/AirQualityPage'

export const Route = createFileRoute('/ovzdusi')({
  ssr: false,
  head: () => ({ meta: [{ title: 'Kvalita ovzduší | SmirkPočasí' }] }),
  component: AirQualityPage,
})
