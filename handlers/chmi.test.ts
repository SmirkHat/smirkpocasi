import { afterEach, describe, expect, it, vi } from 'vitest'
import handler from './chmi'

const NOW = '2026-10-30T17:20:00Z'
const feed = (values: unknown[][]) => ({ ok: true, json: async () => ({ data: { data: { values } } }) })

function call(query: Record<string, string>) {
  const result: { status?: number; body?: any } = {}
  const res = {
    setHeader() {},
    status(code: number) {
      result.status = code
      return this
    },
    json(body: unknown) {
      result.body = body
      return this
    },
  }
  return Promise.resolve(handler({ query }, res)).then(() => result)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('/api/chmi', () => {
  it('passes a bare rain gauge for the closest thermometer, but keeps its rain', async () => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('meta1')) {
          return feed([
            ['gauge', 'G', 'Srážkoměr', 17.25, 49.595, 215],
            ['full', 'F', 'Stanice', 17.28, 49.57, 210],
          ])
        }
        if (url.includes('gauge')) return feed([['gauge', 'SRA10M', NOW, 0.4]])
        return feed([
          ['full', 'T', NOW, 7.5],
          ['full', 'H', NOW, 80],
          ['full', 'F', NOW, 5],
          ['full', 'SRA10M', NOW, 0],
        ])
      }),
    )

    const { status, body } = await call({ lat: '49.594', lon: '17.251' })
    expect(status).toBe(200)
    expect(body.station.name).toBe('Stanice')
    expect(body.current).toMatchObject({ temperature: 7.5, precipitation: 0.4 })
  })
})
