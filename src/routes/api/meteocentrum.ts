import { createFileRoute } from '@tanstack/react-router'
import handler from '../../../handlers/meteocentrum'
import { apiHandlers } from '@/server/adaptVercelHandler'

export const Route = createFileRoute('/api/meteocentrum')({
  server: {
    handlers: apiHandlers(handler),
  },
})
