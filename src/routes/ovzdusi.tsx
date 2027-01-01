import { createFileRoute } from '@tanstack/react-router'
import { loadAnswer } from '@/lib/answers'
import { PAGE_REQUESTS } from '@/lib/pageRequests'
import AirQualityPage from '@/pages/AirQualityPage'

export const Route = createFileRoute('/ovzdusi')({
  ssr: false,
  head: () => ({ meta: [{ title: 'Kvalita ovzduší | SmirkPočasí' }] }),
  // Runs when a finger or a pointer touches the link, so the answer is on its way before the page opens.
  loader: () => {
    if (!import.meta.env.SSR) void loadAnswer(PAGE_REQUESTS['/ovzdusi'], { keep: true })
  },
  component: AirQualityPage,
})
