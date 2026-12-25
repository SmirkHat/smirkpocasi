/**
 * Adapts legacy Vercel-style (req, res) handlers to TanStack Start server routes.
 * Also applies CORS so the same API can be hosted on a separate VPS origin.
 */

import { rememberAnswers } from './rememberAnswers'

export type LegacyRequest = {
  method?: string
  url?: string
  query: Record<string, string>
  headers: Record<string, string | string[] | undefined>
}

export type LegacyResponse = {
  statusCode: number
  headers: Record<string, string>
  status: (code: number) => LegacyResponse
  setHeader: (name: string, value: string) => void
  json: (payload: unknown) => void
  end: (body?: string) => void
}

export type LegacyHandler = (req: LegacyRequest, res: LegacyResponse) => void | Promise<void>

type StartHandlerArgs = { request: Request }

function allowedCorsOrigins(): string[] {
  const raw = process.env.CORS_ORIGINS
  if (raw == null || raw.trim() === '') return ['*']
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

export function corsHeaders(request: Request): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    // The app measures the age of an answer by them: the device's own clock may be wrong.
    'Access-Control-Expose-Headers': 'Date, Age',
  }
  const allowed = allowedCorsOrigins()
  const origin = request.headers.get('Origin')

  if (allowed.includes('*')) {
    headers['Access-Control-Allow-Origin'] = '*'
    return headers
  }

  // Also on answers without the allow header: a shared cache would hand that copy to the allowed site.
  headers.Vary = 'Origin'
  if (origin && allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin

  return headers
}

/**
 * Handlers write `s-maxage` for shared caches. Chromium applies the `stale-while-revalidate` next to it as well
 * and answers a refresh with the previous weather, so browsers get their own header and always ask again.
 * A handler that wants browser caching says so with `max-age`.
 */
export function cacheHeaders(status: number, cacheControl?: string): Record<string, string> {
  if (status >= 400) return { 'Cache-Control': 'no-store' }
  if (!cacheControl) return {}
  if (!cacheControl.includes('s-maxage') || /(^|[\s,])max-age/.test(cacheControl)) return { 'Cache-Control': cacheControl }
  return { 'Cache-Control': 'public, max-age=0, must-revalidate', 'CDN-Cache-Control': cacheControl }
}

function queryOf(request: Request): Record<string, string> {
  return Object.fromEntries(new URL(request.url).searchParams.entries())
}

export function adaptVercelHandler(handler: LegacyHandler) {
  return async ({ request }: StartHandlerArgs): Promise<Response> => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) })
    }

    const query = queryOf(request)

    let statusCode = 200
    const headers: Record<string, string> = {}
    let body: string | undefined
    let settled = false

    const res: LegacyResponse = {
      statusCode: 200,
      headers,
      status(code: number) {
        statusCode = code
        this.statusCode = code
        return this
      },
      setHeader(name: string, value: string) {
        headers[name] = value
      },
      json(payload: unknown) {
        if (!headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json; charset=utf-8'
        }
        body = JSON.stringify(payload)
        settled = true
      },
      end(text?: string) {
        if (text !== undefined) body = text
        settled = true
      },
    }

    const headerBag: Record<string, string | string[] | undefined> = {}
    request.headers.forEach((value, key) => {
      headerBag[key] = value
    })

    const req: LegacyRequest = {
      method: request.method,
      url: request.url,
      query,
      headers: headerBag,
    }

    try {
      await handler(req, res)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      return Response.json(
        { error: 'API handler failed.', detail },
        { status: 500, headers: { ...cacheHeaders(500), ...corsHeaders(request) } },
      )
    }

    // Who may read an answer is decided here. Some handlers still open theirs to every site.
    const { 'Cache-Control': cacheControl, 'Access-Control-Allow-Origin': _open, ...otherHeaders } = headers
    const responseHeaders = {
      ...otherHeaders,
      ...cacheHeaders(statusCode, cacheControl),
      ...corsHeaders(request),
    }

    if (!settled) {
      return new Response(null, { status: statusCode || 204, headers: responseHeaders })
    }

    return new Response(body ?? null, { status: statusCode, headers: responseHeaders })
  }
}

/**
 * GET + OPTIONS (+ HEAD) for every API route — needed for cross-origin VPS API.
 * `rememberBy` picks the parameters an answer depends on; with it, answers are remembered in this process.
 */
export function apiHandlers(handler: LegacyHandler, { rememberBy }: { rememberBy?: (query: Record<string, string>) => object } = {}) {
  const plain = adaptVercelHandler(handler)
  // An answer also carries the CORS headers, which name the asking site when it is on the allow list.
  const questionOf = (request: Request) =>
    JSON.stringify([corsHeaders(request)['Access-Control-Allow-Origin'], rememberBy?.(queryOf(request))])
  const adapted = rememberBy ? rememberAnswers(plain, questionOf) : plain
  return {
    GET: adapted,
    HEAD: adapted,
    OPTIONS: async ({ request }: StartHandlerArgs) =>
      new Response(null, { status: 204, headers: corsHeaders(request) }),
  }
}
