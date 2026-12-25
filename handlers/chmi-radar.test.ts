import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const history = (stamp: string) => `pacz2gmaps3.z_max3d.${stamp}.0.png`
const forecast = (stamp: string, lead: number) => `pacz2gmaps3.fct_z_max.${stamp}.${lead}.png`
const archive = (stamp: string) => `pacz2gmaps3.fct_z_max.${stamp}.ft60s10.tar`

/** One USTAR entry per name, the name being the content too. */
function tar(names: string[]) {
  const blocks = names.flatMap((name) => {
    const header = Buffer.alloc(512)
    header.write(`20261224.2215/${name}`, 0)
    header.write(name.length.toString(8).padStart(11, '0'), 124)
    const body = Buffer.alloc(512)
    body.write(name)
    return [header, body]
  })
  return Buffer.concat([...blocks, Buffer.alloc(1024)])
}

const stamps = { 10: '20261224.2225', 20: '20261224.2235', 30: '20261224.2245', 40: '20261224.2255', 50: '20261224.2305', 60: '20261224.2315' }

let files: Record<string, string | Buffer>
let downloads: string[]
let handler: any

async function call(query: Record<string, string>) {
  const result: any = { status: 200, headers: {} }
  const res = {
    setHeader: (name: string, value: string) => (result.headers[name] = value),
    set statusCode(code: number) {
      result.status = code
    },
    status(code: number) {
      result.status = code
      return this
    },
    json: (body: unknown) => (result.body = body),
    end: (body: Buffer) => (result.body = String(body)),
  }
  await handler({ query }, res)
  return result
}

const image = (file: string) => call({ action: 'image', file })
const frameTimes = async (type: string) =>
  (await call({})).body.frames.filter((frame) => frame.type === type).map((frame) => frame.time.slice(11, 16))

beforeEach(async () => {
  vi.resetModules()
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-24T22:18:00Z'))
  downloads = []
  files = {
    [history('20261224.2215')]: 'observed 22:15',
    [history('20261224.2210')]: 'observed 22:10',
    [archive('20261224.2215')]: tar([10, 20, 30, 40, 50, 60].map((lead) => forecast(stamps[lead], lead))),
    [archive('20261224.2210')]: tar([forecast('20261224.2220', 10), forecast('20261224.2230', 20)]),
  }
  vi.stubGlobal('fetch', async (url: string) => {
    const name = url.split('/').at(-1)!
    downloads.push(name)
    return files[name] === undefined ? new Response('', { status: 404 }) : new Response(files[name] as any)
  })
  handler = (await import('./chmi-radar')).default
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ČHMÚ radar frames', () => {
  it('lists three hours of measurements and the forecast computed from the last one', async () => {
    const measured = await frameTimes('history')
    expect(measured).toHaveLength(37)
    expect([measured[0], measured[1], measured.at(-1)]).toEqual(['19:15', '19:20', '22:15'])
    expect(await frameTimes('nowcast')).toEqual(['22:25', '22:35', '22:45', '22:55', '23:05', '23:15'])
  })

  it('asks for the newest picture by name and downloads nothing twice', async () => {
    await call({})
    vi.mocked(Date.now).mockReturnValue(Date.parse('2026-12-24T22:19:30Z'))
    await call({})
    expect(downloads).toEqual([history('20261224.2215'), archive('20261224.2215')])
  })

  it('goes back to the last published picture and its forecast', async () => {
    delete files[history('20261224.2215')]
    delete files[archive('20261224.2215')]
    expect((await frameTimes('history')).at(-1)).toBe('22:10')
    expect((await frameTimes('nowcast')).slice(0, 2)).toEqual(['22:20', '22:30'])
  })

  it('keeps the measurements when the forecast is missing', async () => {
    delete files[archive('20261224.2215')]
    delete files[archive('20261224.2210')]
    expect(await frameTimes('history')).toHaveLength(37)
    expect(await frameTimes('nowcast')).toEqual([])
  })

  it('reports an outage when nothing came for half an hour, so the map can switch the source', async () => {
    vi.mocked(Date.now).mockReturnValue(Date.parse('2026-12-24T22:50:00Z'))
    expect((await call({})).status).toBe(502)
  })
})

describe('ČHMÚ radar images', () => {
  it('serves a forecast from the archive it was announced in, also after a newer one appeared', async () => {
    const answer = await image(forecast('20261224.2230', 20))
    expect(answer.body).toBe(forecast('20261224.2230', 20))
    expect(downloads).toEqual([archive('20261224.2210')])
    expect(answer.headers['Cache-Control']).toContain('immutable')
  })

  it('downloads every upstream file once, however many requests come', async () => {
    await call({})
    await Promise.all([10, 20, 10, 20].map((lead) => call({ action: 'image', lead: String(lead) })))
    await Promise.all([1, 2, 3].map(() => image(history('20261224.2215'))))
    expect(downloads).toEqual([history('20261224.2215'), archive('20261224.2215')])
  })

  it('reports a missing image instead of drawing a rainless one', async () => {
    expect((await image(history('20261224.2216'))).status).toBe(404)
    expect((await call({ action: 'image', lead: '999' })).status).toBe(404)
  })

  it('refuses names that are not radar files', async () => {
    expect((await image('../secret.png')).status).toBe(400)
    expect(downloads).toEqual([])
  })
})
