import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseCoordinates } from './coordinates'
import home from './home'

afterEach(() => vi.unstubAllGlobals())

describe('coordinates from a request', () => {
  it('accepts places on Earth', () => {
    expect(parseCoordinates({ lat: '50.075', lon: '14.438' })).toEqual({ lat: 50.075, lon: 14.438 })
    expect(parseCoordinates({ lat: '0', lon: '-180' })).toEqual({ lat: 0, lon: -180 })
  })

  it.each([
    ['missing', {}],
    ['empty, which Number() reads as 0', { lat: '', lon: '' }],
    ['blank, which Number() reads as 0 too', { lat: ' ', lon: '\t' }],
    ['not numbers', { lat: '50,51', lon: '../admin' }],
    ['off the globe', { lat: '999', lon: '14' }],
    ['infinite', { lat: 'Infinity', lon: '14' }],
  ])('rejects %s', (_name, query) => {
    expect(parseCoordinates(query)).toBeNull()
  })

  it('stops a bad home request before it spends any provider quota', async () => {
    const upstream = vi.fn(async () => Response.json({}))
    vi.stubGlobal('fetch', upstream)
    let status = 0
    const res = {
      setHeader() {},
      status(code: number) {
        status = code
        return this
      },
      json() {},
    }
    await home({ method: 'GET', query: { lat: '999', lon: '' } }, res)
    expect(status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })
})
