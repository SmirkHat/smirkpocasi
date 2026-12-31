import { createFileRoute } from '@tanstack/react-router'
import { riverOutlook } from '../../server/riverOutlook'

export const Route = createFileRoute('/api/river-outlook')({
  server: {
    handlers: {
      GET: ({ request }) => riverOutlook(request),
      OPTIONS: ({ request }) => riverOutlook(request),
    },
  },
})
