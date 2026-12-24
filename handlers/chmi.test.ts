import { afterEach, describe, expect, it, vi } from 'vitest'
import handler from './chmi'
import { normalizeCHMI } from '../src/api/normalizers/chmi'
import { PROVIDERS } from '../src/config/providers'
import { buildResult } from '../src/utils/consensusCore'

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

  const STATIONS = [
    ['gauge', 'G', 'Srážkoměr', 17.25, 49.595, 215],
    ['full', 'F', 'Stanice', 17.28, 49.57, 210],
    ['far', 'X', 'Vzdálený srážkoměr', 17.6, 49.57, 210],
  ]
  const FILES = {
    gauge: [['gauge', 'SRA10M', NOW, 0.4]],
    full: [['full', 'T', NOW, 7.5]],
    far: [['far', 'SRA10M', NOW, 3]],
  }
  const minutesAgo = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString()

  /** What the page would say about the rain with ČHMÚ as its only source. */
  function currentRain(body: any) {
    const settled = PROVIDERS.filter((provider) => provider.enabled).map((provider) =>
      provider.id === 'chmi'
        ? { status: 'fulfilled', value: normalizeCHMI(body) }
        : { status: 'rejected', reason: new Error('down') },
    )
    return buildResult(settled, Date.parse(NOW)).currentRain
  }

  async function askWithSensors(sensors: unknown[][], stationFiles: Record<string, unknown[][]> = FILES) {
    vi.resetModules()
    vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] })
    const files: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('meta1')) return feed(STATIONS)
      if (url.includes('meta2')) return feed(sensors)
      const wsi = url.match(/10m-(\w+)-/)![1]
      files.push(wsi)
      return feed(stationFiles[wsi])
    })
    const fresh = (await import('./chmi')).default
    let body: any
    await fresh({ query: { lat: '49.594', lon: '17.251' } }, { setHeader() {}, status: () => ({ json: (value) => (body = value) }) })
    return { body, files }
  }

  it('downloads only stations that measure what it needs', async () => {
    const { body, files } = await askWithSensors([
      ['10M', 'gauge', 'SRA10M'],
      ['1H', 'gauge', 'T'],
      ['10M', 'full', 'T'],
    ])
    expect(files.sort()).toEqual(['full', 'gauge'])
    expect(body.current).toMatchObject({ temperature: 7.5, precipitation: 0.4 })
  })

  it('does not report rain from beyond the thermometer as if it fell next to it', async () => {
    const { body } = await askWithSensors([
      ['10M', 'full', 'T'],
      ['10M', 'far', 'SRA10M'],
    ])
    expect(body.current.temperature).toBe(7.5)
    expect(body.current.precipitation).toBeUndefined()
  })

  const BOTH = [['10M', 'gauge', 'SRA10M'], ['10M', 'full', 'T'], ['10M', 'full', 'SRA10M']]

  it.each([60, 300])('never presents rain from a gauge silent for %i minutes as rain now', async (silentFor) => {
    const { body } = await askWithSensors(BOTH, {
      gauge: [['gauge', 'SRA10M', minutesAgo(silentFor), 1.4]],
      full: [['full', 'T', minutesAgo(20), 7.5], ['full', 'SRA10M', minutesAgo(20), 0]],
    })
    expect(body.current).toMatchObject({ temperature: 7.5, precipitation: 0 })
    expect(currentRain(body)).toMatchObject({ state: 'unknown', observedMm60: null })
  })

  it('judges the age of the rain by the gauge, not by the thermometer', async () => {
    const { body } = await askWithSensors(BOTH, {
      gauge: [['gauge', 'SRA10M', minutesAgo(48), 1.4]],
      full: [['full', 'T', minutesAgo(40), 7.5]],
    })
    expect(body.current.precipitation).toBe(1.4)
    expect(currentRain(body)).toMatchObject({ state: 'unknown', observedMm60: null })
  })

  it('still reports rain that is falling, with the time and distance of its gauge', async () => {
    const { body } = await askWithSensors(BOTH, {
      gauge: [['gauge', 'SRA10M', minutesAgo(20), 0.5]],
      full: [['full', 'T', minutesAgo(20), 7.5], ['full', 'SRA10M', minutesAgo(20), 0]],
    })
    const rain = currentRain(body)
    expect(rain).toMatchObject({ state: 'raining', observedMm60: 3 })
    expect(rain.evidence[0].observedAt).toBe(minutesAgo(20))
    expect(rain.evidence[0].distanceKm).toBeLessThan(0.2)
  })
})
