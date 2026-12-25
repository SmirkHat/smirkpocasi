import { afterEach, describe, expect, it } from 'vitest'
import { adaptVercelHandler, corsHeaders, type LegacyHandler } from './adaptVercelHandler'

function answer(status: number, cacheControl?: string): LegacyHandler {
  return (_req, res) => {
    if (cacheControl) res.setHeader('Cache-Control', cacheControl)
    res.status(status).json({})
  }
}

const respond = (handler: LegacyHandler, headers = {}) =>
  adaptVercelHandler(handler)({ request: new Request('https://api.test/api/x', { headers }) })

afterEach(() => {
  delete process.env.CORS_ORIGINS
})

describe('cache headers of API answers', () => {
  it('keeps the shared cache lifetime away from browsers', async () => {
    const response = await respond(answer(200, 'public, s-maxage=90, stale-while-revalidate=210'))
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
    expect(response.headers.get('CDN-Cache-Control')).toBe('public, s-maxage=90, stale-while-revalidate=210')
  })

  it.each(['no-store', 'private, max-age=300', 'public, max-age=300, s-maxage=600'])('passes on %s', async (value) => {
    const response = await respond(answer(200, value))
    expect(response.headers.get('Cache-Control')).toBe(value)
    expect(response.headers.get('CDN-Cache-Control')).toBeNull()
  })

  it.each([400, 404, 502])('never lets a cache keep a %i', async (status) => {
    const response = await respond(answer(status, 'public, s-maxage=300, stale-while-revalidate=600'))
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('CDN-Cache-Control')).toBeNull()
  })

  it('does not cache a handler that throws', async () => {
    const response = await respond(() => {
      throw new Error('boom')
    })
    expect(response.status).toBe(500)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })
})

describe('CORS with an allow list', () => {
  it('varies by origin even when this request gets no allow header', () => {
    process.env.CORS_ORIGINS = 'https://ui.test'
    const plain = corsHeaders(new Request('https://api.test/api/x'))
    expect(plain.Vary).toBe('Origin')
    expect(plain['Access-Control-Allow-Origin']).toBeUndefined()
    const allowed = corsHeaders(new Request('https://api.test/api/x', { headers: { Origin: 'https://ui.test' } }))
    expect(allowed['Access-Control-Allow-Origin']).toBe('https://ui.test')
    // Without it the app cannot tell how old an answer is when the device clock is wrong.
    expect(allowed['Access-Control-Expose-Headers']).toBe('Date, Age')
  })

  it('does not let a handler open its answer to every site', async () => {
    process.env.CORS_ORIGINS = 'https://ui.test'
    const handler: LegacyHandler = (_req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.json({})
    }
    expect((await respond(handler, { Origin: 'https://other.test' })).headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect((await respond(handler, { Origin: 'https://ui.test' })).headers.get('Access-Control-Allow-Origin')).toBe('https://ui.test')
  })
})
