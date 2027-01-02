import { createFileRoute } from '@tanstack/react-router'
import { heroSkyHandler } from '../../../handlers/hero-sky'

export const Route = createFileRoute('/api/hero-sky')({
  server: {
    handlers: {
      GET: ({ request }) => heroSkyHandler(request),
      OPTIONS: ({ request }) => heroSkyHandler(request),
    },
  },
})
