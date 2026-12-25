import { createFileRoute } from '@tanstack/react-router'
import handler from '../../../handlers/lightning'
import { apiHandlers } from '@/server/adaptVercelHandler'

export const Route = createFileRoute('/api/lightning')({
  server: {
    handlers: apiHandlers(handler),
  },
})
