import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { palettePng, tar } from './radarPicture.testing'
import { chmiMap } from './upstreams.testing'

const SECOND = 1000
const MINUTE = 60 * SECOND
const START = Date.parse('2026-12-25T10:00:00Z')

const stamp = (ms: number) => new Date(ms).toISOString().replace(/\D/g, '').replace(/^(\d{8})(\d{4}).*/, '$1.$2')
const timeOf = (url: string) => Date.parse(url.replace(/^.*?\.(\d{4})(\d\d)(\d\d)\.(\d\d)(\d\d)\..*$/, '$1-$2-$3T$4:$5:00Z'))

/** The files as ČHMÚ publishes them: radar 5 s after its time, station readings 16 minutes after theirs. */
function open(url: string, png: Uint8Array<ArrayBuffer>) {
  if (url.includes('/radar/')) {
    const time = timeOf(url)
    if (Date.now() < time + 5 * SECOND) return new Response(null, { status: 404 })
    if (!url.endsWith('.tar')) return new Response(png)
    const files = [10, 20, 30, 40, 50, 60].map((lead) => [`pacz2gmaps3.fct_z_max.${stamp(time + lead * MINUTE)}.${lead}.png`, Buffer.from(png)])
    return new Response(new Uint8Array(tar(Object.fromEntries(files))))
  }
  if (url.includes('data-provider')) {
    const measuredAt = Math.floor((Date.now() - 16 * MINUTE) / (10 * MINUTE)) * 10 * MINUTE
    return chmiMap(Date.now(), (Date.now() - measuredAt) / MINUTE, 3)(url.match(/10m\/(\w+)\//)![1])
  }
  return new Response(null, { status: 503 })
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ now: START })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('asks for every scheduled file once, whenever the health check comes', async () => {
  const png = new Uint8Array(palettePng(() => 0))
  const asked: { url: string; status: number }[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const response = open(url, png)
    asked.push({ url, status: response.status })
    return response
  })
  const { keepNationalDataFresh } = await import('./nationalData')
  const count = (part: string) => asked.filter(({ url }) => url.includes(part)).length

  for (let step = 0; step < 120; step += 1) {
    keepNationalDataFresh()
    await vi.advanceTimersByTimeAsync(30 * SECOND)
  }
  // An hour has 12 radar pictures with a forecast each, and 6 new readings in each of the two station files.
  expect(count('/maxz/')).toBeLessThanOrEqual(13)
  expect(count('/fct_maxz/')).toBeLessThanOrEqual(13)
  // The rain sums of 24 hours, and then one.
  expect(count('/merge1h/')).toBe(25)
  expect(count('/10m/T/')).toBeLessThanOrEqual(8)
  expect(count('/10m/H/')).toBeLessThanOrEqual(8)
  expect(asked.filter(({ status }) => status === 404)).toEqual([])
  // A free instance run by volunteers. Its catalogue is loaded when somebody opens the map.
  expect(count('librewxr')).toBe(0)
})
