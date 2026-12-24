import { createFileRoute } from '@tanstack/react-router'
import BenchmarkPage from '@/pages/BenchmarkPage'

export const Route = createFileRoute('/benchmark')({
  head: () => ({ meta: [{ title: 'Přesnost předpovědí | SmirkPočasí' }] }),
  component: BenchmarkPage,
})
