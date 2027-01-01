import { createFileRoute } from '@tanstack/react-router'
import { loadAnswer } from '@/lib/answers'
import { PAGE_REQUESTS } from '@/lib/pageRequests'
import BenchmarkPage from '@/pages/BenchmarkPage'

export const Route = createFileRoute('/benchmark')({
  head: () => ({ meta: [{ title: 'Přesnost předpovědí | SmirkPočasí' }] }),
  // Runs when a finger or a pointer touches the link, so the answer is on its way before the page opens.
  loader: () => {
    if (!import.meta.env.SSR) void loadAnswer(PAGE_REQUESTS['/benchmark'], { keep: true })
  },
  component: BenchmarkPage,
})
