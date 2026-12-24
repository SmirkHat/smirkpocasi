import { createFileRoute } from '@tanstack/react-router'
import handler from '../../../handlers/benchmark'
import { apiHandlers } from '@/server/adaptVercelHandler'

export const Route = createFileRoute('/api/benchmark')({
  server: {
    handlers: apiHandlers(handler, { remember: true }),
  },
})
