import { createFileRoute } from '@tanstack/react-router'
import HydroPage from '@/pages/HydroPage'

export const Route = createFileRoute('/hydro')({
  head: () => ({ meta: [{ title: 'Voda | SmirkPočasí' }] }),
  component: HydroPage,
})
