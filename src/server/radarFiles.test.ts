import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { palettePng, tar } from './radarPicture.testing'

const SECOND = 1000
const MINUTE = 60 * SECOND
const at = (time: string) => Date.parse(`2026-12-25T${time}Z`)
const stamp = (ms: number) => new Date(ms).toISOString().replace(/\D/g, '').replace(/^(\d{8})(\d{4}).*/, '$1.$2')
const observation = (time: string) => `pacz2gmaps3.z_max3d.20261225.${time}.0.png`
const forecast = (time: string, lead: number | string) => `pacz2gmaps3.fct_z_max.20261225.${time}.${lead}.png`

let png: Buffer
let downloads: string[]
/** Seconds after its own time when a file appears at ČHMÚ. */
let publishedAfter: number

function serve(url: string) {
  const file = url.split('/').at(-1)!
  downloads.push(file)
  const time = Date.parse(file.replace(/^.*?\.(\d{4})(\d\d)(\d\d)\.(\d\d)(\d\d)\..*$/, '$1-$2-$3T$4:$5:00Z'))
  if (Date.now() < time + publishedAfter * SECOND) return new Response(null, { status: 404 })
  if (!file.endsWith('.tar')) return new Response(new Uint8Array(png))
  const leads = [10, 20, 30, 40, 50, 60]
  const files = leads.map((lead) => [`x/pacz2gmaps3.fct_z_max.${stamp(time + lead * MINUTE)}.${lead}.png`, png])
  return new Response(new Uint8Array(tar(Object.fromEntries(files))))
}

async function image(file: string) {
  const { default: handler } = await import('../../handlers/chmi-radar')
  let status = 200
  const res = {
    setHeader() {},
    set statusCode(code: number) {
      status = code
    },
    status(code: number) {
      status = code
      return this
    },
    json() {},
    end() {},
  }
  await handler({ query: { action: 'image', file } }, res)
  return status
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ now: at('10:18:00') })
  png = palettePng(() => 0)
  downloads = []
  publishedAfter = 5
  vi.stubGlobal('fetch', async (url: string) => serve(url))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Rain at a place also asks for the gauges around, which is no radar file. */
const radarDownloads = () => downloads.filter((name) => name.startsWith('pacz2gmaps3')).sort()

describe('ČHMÚ radar files', () => {
  it('are downloaded once for the radar page and for the rain at a place', async () => {
    const { chmiRadarFrames } = await import('../../handlers/chmi-radar')
    const { radarRainAhead, radarRainNow } = await import('./radarRain')
    await Promise.all([chmiRadarFrames.current(), radarRainNow(50, 14), radarRainAhead(50, 14)])
    expect(radarDownloads()).toEqual(['pacz2gmaps3.fct_z_max.20261225.1015.ft60s10.tar', observation('1015')])
  })

  it.each(['the radar page', 'the rain at a place'])('serve the other one as well when %s asks first', async (first) => {
    png = palettePng(() => 5)
    const { chmiRadarFrames } = await import('../../handlers/chmi-radar')
    const { radarRainAhead, radarRainNow } = await import('./radarRain')
    const askForMap = async () => {
      const frames = await chmiRadarFrames.current()
      expect(frames.filter(({ type }) => type === 'nowcast')).toHaveLength(6)
      for (const { file } of frames.slice(-7)) expect(await image(file)).toBe(200)
    }
    const askForRain = async () => {
      expect(await radarRainNow(50, 14)).toEqual({ observedAt: '2026-12-25T10:15:00.000Z', raining: true, partly: false, aloft: false, wetAround: false })
      expect((await radarRainAhead(50, 14))!.steps.slice(0, 6).every(({ mmPerHour }) => mmPerHour > 0)).toBe(true)
    }
    for (const ask of first === 'the radar page' ? [askForMap, askForRain] : [askForRain, askForMap]) await ask()
    expect(radarDownloads()).toEqual(['pacz2gmaps3.fct_z_max.20261225.1015.ft60s10.tar', observation('1015')])
  })

  it('are not asked for before they can be out, and a late one not all the time', async () => {
    const { chmiRadarFrames } = await import('../../handlers/chmi-radar')
    const { radarForecast, radarPicture } = await import('./radarRain')
    publishedAfter = 130
    await Promise.all([chmiRadarFrames.current(), radarForecast.current()])
    downloads = []
    // Like the health check: every 30 s, here from 10:18 to 10:24.
    for (let step = 0; step < 12; step += 1) {
      await vi.advanceTimersByTimeAsync(30 * SECOND)
      for (const dataset of [chmiRadarFrames, radarPicture, radarForecast]) dataset.refreshAhead()
      await vi.advanceTimersByTimeAsync(0)
    }
    const asked = downloads.filter((file) => file === observation('1020'))
    expect(asked.length).toBeGreaterThan(1)
    expect(asked.length).toBeLessThanOrEqual(3)
    expect((await radarPicture.current()).observedAt).toBe(at('10:20:00'))
  })

  it.each([
    ['a lead no archive holds', forecast('1020', 5)],
    ['a time between two pictures', forecast('1023', 10)],
    ['a forecast that has not been computed yet', forecast('1130', 10)],
    ['a forecast from yesterday', 'pacz2gmaps3.fct_z_max.20261224.1025.10.png'],
    ['a picture from yesterday', 'pacz2gmaps3.z_max3d.20261224.1015.0.png'],
    ['a picture from the future', observation('1020')],
  ])('cost ČHMÚ nothing when somebody asks for %s', async (_name, file) => {
    expect(await image(file)).toBe(404)
    expect(downloads).toEqual([])
  })

  it('cost one archive when an image is missing in it, however often it is asked for', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      downloads.push(url)
      return new Response(new Uint8Array(tar({ [forecast('1025', 10)]: png })))
    })
    for (let request = 0; request < 50; request += 1) expect(await image(forecast('1035', 20))).toBe(404)
    expect(await image(forecast('1025', 10))).toBe(200)
    expect(downloads).toHaveLength(1)
  })

  it('are asked for again soon after an error, unlike one that is hours late', async () => {
    let status = 503
    vi.stubGlobal('fetch', async (url: string) => {
      downloads.push(url)
      return new Response(new Uint8Array(png), { status })
    })
    expect(await image(observation('0900'))).toBe(404)
    vi.advanceTimersByTime(MINUTE)
    status = 200
    expect(await image(observation('0900'))).toBe(200)

    status = 404
    await image(observation('0905'))
    vi.advanceTimersByTime(5 * MINUTE)
    await image(observation('0905'))
    expect(downloads).toHaveLength(3)
  })
})
