import { createFileRoute } from '@tanstack/react-router'
import { operaRadar } from '../../../handlers/opera-radar'

export const Route = createFileRoute('/api/opera-radar')({
  server: {
    handlers: {
      GET: ({ request }) => operaRadar(request),
      OPTIONS: ({ request }) => operaRadar(request),
    },
  },
})
