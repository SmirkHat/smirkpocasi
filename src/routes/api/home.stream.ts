import { createFileRoute } from '@tanstack/react-router'
import { corsHeaders } from '@/server/adaptVercelHandler'
import { parseCoordinates } from '../../../handlers/coordinates'
import { streamHomeBundle } from '../../../handlers/home'

function sseChunk(event: string, data: unknown) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

export const Route = createFileRoute('/api/home/stream')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const place = parseCoordinates({
          lat: url.searchParams.get('lat') ?? undefined,
          lon: url.searchParams.get('lon') ?? undefined,
        })
        const cors = corsHeaders(request)
        if (!place) {
          return Response.json(
            { error: 'Chybí platné lat nebo lon.' },
            { status: 400, headers: cors },
          )
        }

        const encoder = new TextEncoder()
        const stream = new ReadableStream({
          async start(controller) {
            let closed = false
            const safeEnqueue = (text: string) => {
              if (closed || request.signal.aborted) return
              try {
                controller.enqueue(encoder.encode(text))
              } catch {
                closed = true
              }
            }
            const close = () => {
              if (closed) return
              closed = true
              try {
                controller.close()
              } catch {
                // already closed
              }
            }
            request.signal.addEventListener('abort', close, { once: true })

            try {
              await streamHomeBundle(place.lat, place.lon, (event, data, state) => {
                safeEnqueue(sseChunk(event, { ...data, cacheState: state }))
              })
            } catch (error) {
              safeEnqueue(
                sseChunk('failure', {
                  error: 'Home bundle failed.',
                  detail: error instanceof Error ? error.message : String(error),
                }),
              )
            } finally {
              close()
            }
          },
        })

        return new Response(stream, {
          status: 200,
          headers: {
            ...cors,
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store, no-transform',
            'X-Accel-Buffering': 'no',
          },
        })
      },
      OPTIONS: async ({ request }) =>
        new Response(null, { status: 204, headers: corsHeaders(request) }),
    },
  },
})
