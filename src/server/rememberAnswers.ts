type RouteHandler = (args: { request: Request }) => Promise<Response>
type Answer = { body: string; status: number; headers: [string, string][] }
type Entry = { storedAt: number; ttlMs: number; answer: Promise<Answer> }

const MAX_ENTRIES = 200
// A run that hangs must not take everybody who asks later down with it.
const SHARE_UNFINISHED_MS = 10_000

function sharedSeconds(headers: Headers) {
  const value = headers.get('CDN-Cache-Control')?.match(/s-maxage=(\d+)/)?.[1]
  return value ? Number(value) : 0
}

/** What is left of the lifetime, so a CDN in front does not start it again. */
function toResponse({ body, status, headers }: Answer, ageMs: number) {
  const response = new Response(body, { status, headers })
  const remaining = Math.max(0, sharedSeconds(response.headers) - Math.ceil(ageMs / 1000))
  const cdn = response.headers.get('CDN-Cache-Control')
  if (cdn) response.headers.set('CDN-Cache-Control', cdn.replace(/s-maxage=\d+/, `s-maxage=${remaining}`))
  return response
}

/**
 * Applies a route's own `s-maxage` in this process, because no CDN does it for the API host: the same question
 * within that time costs nothing, and simultaneous ones share a single run. Only for answers that depend on
 * the URL alone, and errors are never kept.
 */
export function rememberAnswers(handler: RouteHandler): RouteHandler {
  const entries = new Map<string, Entry>()

  async function run(args: { request: Request }): Promise<Answer> {
    const response = await handler(args)
    return { body: await response.text(), status: response.status, headers: [...response.headers] }
  }

  return async ({ request }) => {
    const url = new URL(request.url)
    url.searchParams.sort()
    // CORS headers depend on the asking site when there is an allow list.
    const key = `${request.headers.get('Origin') ?? ''} ${url.pathname}${url.search}`

    const known = entries.get(key)
    const ageMs = known ? Date.now() - known.storedAt : 0
    if (known && ageMs < known.ttlMs) return toResponse(await known.answer, ageMs)

    const entry: Entry = { storedAt: Date.now(), ttlMs: SHARE_UNFINISHED_MS, answer: run({ request }) }
    entries.delete(key)
    while (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value as string)
    entries.set(key, entry)
    try {
      const answer = await entry.answer
      entry.ttlMs = answer.status === 200 ? sharedSeconds(new Headers(answer.headers)) * 1000 : 0
      return toResponse(answer, 0)
    } catch (error) {
      entries.delete(key)
      throw error
    }
  }
}
