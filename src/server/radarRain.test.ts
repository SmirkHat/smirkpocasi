import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FADED_INDEX, FADED_RAIN_INDEX, GREY_INDEX, palettePng, tar } from './radarPicture.testing'

const SECOND = 1000
const MINUTE = 60 * SECOND
const NOW = Date.parse('2026-12-24T22:12:30Z')
const PRAHA = { lat: 50.075, lon: 14.438 }
/** Praha's pixel in the whole picture. */
const COL = 226
const ROW = 239

type Pixel = (col: number, row: number) => number
const dry: Pixel = () => 0
const within = (radius: number, value: number): Pixel => (col, row) =>
  Math.abs(col - COL) <= radius && Math.abs(row - ROW) <= radius ? value : 0

let published: Map<string, () => Response | Promise<Response>>
let archives: Map<string, () => Response>
const requests = vi.fn()

function publish(stamp: string, pixel: Pixel, size?: Parameters<typeof palettePng>[1]) {
  const png = palettePng(pixel, size)
  published.set(stamp, () => new Response(new Uint8Array(png)))
}

/** Publishes the picture of 22:10 and ČHMÚ's forecast for 10 to 60 minutes. `at` gets the minutes ahead. */
function publishForecast(at: (minutes: number) => Pixel, leads = [10, 20, 30, 40, 50, 60]) {
  publish('20261224.2210', at(0))
  const files = leads.map((lead) => {
    const valid = new Date(Date.parse('2026-12-24T22:10:00Z') + lead * MINUTE).toISOString().replace(/\D/g, '')
    return [`20261224.2210/pacz2gmaps3.fct_z_max.${valid.slice(0, 8)}.${valid.slice(8, 12)}.${lead}.png`, palettePng(at(lead))]
  })
  const archive = tar(Object.fromEntries(files))
  archives.set('20261224.2210', () => new Response(new Uint8Array(archive)))
}

/** A rain area 60 km wide whose front stands `km` west of Praha now and moves east by a kilometre a minute. */
const movingEast = (km: number) => (minutes: number): Pixel => (col, row) => {
  const front = COL - km + minutes
  return col <= front && col > front - 60 && Math.abs(row - ROW) < 70 ? 5 + ((col - minutes) % 3) : 0
}

async function radar() {
  vi.resetModules()
  return import('./radarRain')
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  published = new Map()
  archives = new Map()
  requests.mockReset()
  vi.stubGlobal('fetch', async (url: string) => {
    requests(url)
    const stamp = url.match(/\.(\d{8}\.\d{4})\./)?.[1] ?? ''
    return (url.endsWith('.tar') ? archives : published).get(stamp)?.() ?? new Response(null, { status: 404 })
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Rain at the place also asks for the gauges around it. */
const pictureRequests = () => requests.mock.calls.filter(([url]) => url.endsWith('.png'))

describe('radarRainNow', () => {
  it('sees rain at the place in the newest published picture', async () => {
    publish('20261224.2205', within(3, 2))
    const { radarRainNow } = await radar()
    expect(await radarRainNow(PRAHA.lat, PRAHA.lon)).toEqual({ observedAt: '2026-12-24T22:05:00.000Z', raining: true, partly: false, aloft: false, wetAround: false })
    expect(await radarRainNow(49.2, 16.6)).toEqual({ observedAt: '2026-12-24T22:05:00.000Z', raining: false, partly: false, aloft: false, wetAround: false })
  })

  it.each([
    ['faint echo under 8 dBZ', within(3, 1)],
    ['echo that does not reach the ground', within(3, FADED_INDEX)],
  ])('does not call %s rain', async (_, pixel) => {
    publish('20261224.2210', pixel)
    expect(await (await radar()).radarRainNow(PRAHA.lat, PRAHA.lon)).toMatchObject({ raining: false, partly: false, aloft: false, wetAround: false })
  })

  it.each([
    ['a gauge nearby caught rain', '0,2', '2026-12-24T22:00:00Z', true],
    ['the gauges around are dry', '0,0', '2026-12-24T22:00:00Z', false],
    ['the rain in the gauge is hours old', '0,2', '2026-12-24T19:00:00Z', false],
  ])('judges echo above the ground by whether %s', async (_, value, lastMeasurement, expected) => {
    publish('20261224.2210', within(3, FADED_RAIN_INDEX))
    const radarFetch = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('/metadata/meta1-')) return Response.json({ data: { data: { values: [['wsi', 'NEAR', 'Praha', 14.5, 50.1, 200]] } } })
      if (url.includes('/metadata/meta2-')) return Response.json({ data: { data: { values: [] } } })
      if (!url.includes('/1h/SRA1H/')) return radarFetch(url)
      // A file with only a few stations is taken for a broken one.
      const others = Array.from({ length: 100 }, (_, index) => ({ properties: { id: `FAR${index}`, value: '0,0', lastMeasurement } }))
      return Response.json({ features: [{ properties: { id: 'NEAR', value, lastMeasurement } }, ...others] })
    })
    const { radarRainNow } = await radar()
    expect(await radarRainNow(PRAHA.lat, PRAHA.lon)).toMatchObject({ raining: false, aloft: true, wetAround: expected })
  })

  it('leaves open an echo that covers only a part of the surroundings', async () => {
    publish('20261224.2210', within(1, 6))
    expect(await (await radar()).radarRainNow(PRAHA.lat, PRAHA.lon)).toMatchObject({ raining: false, partly: true })
  })

  it('says nothing where the radar does not see', async () => {
    publish('20261224.2210', (col) => (col > 500 ? GREY_INDEX : 0))
    const { radarRainNow } = await radar()
    expect(await radarRainNow(49.5, 18.6)).toBeNull()
    expect(await radarRainNow(48.2, 21.0)).toBeNull()
    expect(await radarRainNow(52.0, 14.4)).toBeNull()
    expect(await radarRainNow(40.7, -74)).toBeNull()
  })

  it('downloads a picture once for everybody and looks for a newer one after a minute', async () => {
    publish('20261224.2210', dry)
    const { radarRainNow } = await radar()
    await Promise.all([radarRainNow(50, 14), radarRainNow(49, 16)])
    await radarRainNow(50, 15)
    expect(pictureRequests()).toHaveLength(1)
    vi.setSystemTime(NOW + 3 * MINUTE)
    publish('20261224.2215', within(3, 4))
    expect(await radarRainNow(PRAHA.lat, PRAHA.lon)).toEqual({ observedAt: '2026-12-24T22:15:00.000Z', raining: true, partly: false, aloft: false, wetAround: false })
    expect(pictureRequests()).toHaveLength(2)
  })

  it('does not use a picture older than 20 minutes', async () => {
    publish('20261224.2210', within(3, 4))
    const { radarRainNow } = await radar()
    await radarRainNow(PRAHA.lat, PRAHA.lon)
    vi.setSystemTime(Date.parse('2026-12-24T22:29:00Z'))
    expect((await radarRainNow(PRAHA.lat, PRAHA.lon))?.raining).toBe(true)
    vi.setSystemTime(Date.parse('2026-12-24T22:31:00Z'))
    expect(await radarRainNow(PRAHA.lat, PRAHA.lon)).toBeNull()
  })

  it('gives up on a hanging download after a second', async () => {
    published.set('20261224.2210', () => new Promise<Response>(() => undefined))
    const { radarRainNow } = await radar()
    const answer = radarRainNow(PRAHA.lat, PRAHA.lon)
    await vi.advanceTimersByTimeAsync(SECOND)
    expect(await answer).toBeNull()
  })

  it.each([
    ['another size', () => publish('20261224.2210', within(3, 4), { width: 700, height: 460 })],
    ['other colours', () => publish('20261224.2210', within(3, 1), { palette: [[0, 0, 0], [1, 2, 3]] })],
    ['something that is not a picture', () => published.set('20261224.2210', () => new Response('<html>'))],
    ['an error', () => published.set('20261224.2210', () => new Response(null, { status: 500 }))],
  ])('says nothing when ČHMÚ sends %s', async (_, send) => {
    send()
    expect(await (await radar()).radarRainNow(PRAHA.lat, PRAHA.lon)).toBeNull()
  })
})

describe('radarRainAhead', () => {
  const rainy = (rain: { steps: { mmPerHour: number }[] } | null) => rain!.steps.map((step) => step.mmPerHour > 0.5)

  it('says when rain on its way arrives', async () => {
    publishForecast(movingEast(35))
    const rain = await (await radar()).radarRainAhead(PRAHA.lat, PRAHA.lon)
    expect(rain?.observedAt).toBe('2026-12-24T22:10:00.000Z')
    expect(rainy(rain)).toEqual([...Array(3).fill(false), ...Array(7).fill(true), false, false])
    const [first, , , , fifth] = rain!.steps
    expect(fifth.logOdds - first.logOdds).toBeGreaterThan(4)
  })

  it("carries ČHMÚ's last picture on for the second hour", async () => {
    publishForecast(movingEast(75))
    const rain = await (await radar()).radarRainAhead(PRAHA.lat, PRAHA.lon)
    expect(rainy(rain)).toEqual([...Array(7).fill(false), ...Array(5).fill(true)])
  })

  it('ends where the echo would have to come from outside the picture', async () => {
    const nearEdge = (minutes: number): Pixel => (col, row) => (col > 20 + minutes && col < 60 + minutes && row > 150 && row < 330 ? 6 : 0)
    publishForecast(nearEdge)
    const cheb = await (await radar()).radarRainAhead(50.07, 12.1)
    expect(cheb!.steps.length).toBeGreaterThan(3)
    expect(cheb!.steps.length).toBeLessThan(7)
  })

  it('counts echo that has not reached the ground yet', async () => {
    publishForecast(() => within(15, FADED_INDEX))
    const { radarRainAhead } = await radar()
    const low = await radarRainAhead(49.2, 16.6)
    publishForecast(() => within(15, 2))
    expect((await radarRainAhead(PRAHA.lat, PRAHA.lon))!.steps[0].logOdds).toBe(low!.steps[0].logOdds)
  })

  it('shares one download and one motion search between places', async () => {
    publishForecast(movingEast(35))
    const { radarRainAhead, radarRainNow } = await radar()
    await Promise.all([radarRainAhead(50, 14), radarRainAhead(49, 16), radarRainNow(50, 15)])
    expect(requests).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['is not published yet', () => publish('20261224.2210', dry)],
    ['lacks a picture', () => publishForecast(movingEast(35), [10, 20, 30, 40, 50])],
  ])('says nothing when the forecast %s, while the picture still tells about now', async (_, send) => {
    send()
    const { radarRainAhead, radarRainNow } = await radar()
    expect(await radarRainAhead(PRAHA.lat, PRAHA.lon)).toBeNull()
    expect((await radarRainNow(PRAHA.lat, PRAHA.lon))?.raining).toBe(false)
  })

  it('says nothing outside the picture, and does not wait for it there', async () => {
    published.set('20261224.2210', () => new Promise<Response>(() => undefined))
    const { radarRainAhead, radarRainNow } = await radar()
    expect(await Promise.all([radarRainAhead(51.5, -0.12), radarRainNow(51.5, -0.12)])).toEqual([null, null])
    expect(Date.now()).toBe(NOW)
    expect(requests).not.toHaveBeenCalled()
  })
})
