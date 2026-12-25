import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onFakeClock } from '../src/server/fakeClock.testing'
import { runLegacyJson } from '../src/server/runLegacyHandler'

const MINUTE = 60_000
const START = Date.parse('2026-12-24T12:00:00Z')

const info = (event: string, onset: string, expires: string) => `<info><language>cs</language><event>${event}</event>
  <severity>Severe</severity><certainty>Likely</certainty><onset>${onset}</onset><expires>${expires}</expires>
  <area><areaDesc>Hlavní město Praha</areaDesc>
    <geocode><valueName>CISORP</valueName><value>1100</value></geocode></area></info>`
const FEED = `<alert>${info('Silný vítr', '2026-12-24T10:00:00Z', '2026-12-24T12:30:00Z')}
  ${info('Náledí', '2026-12-24T12:10:00Z', '2026-12-24T20:00:00Z')}</alert>`

let handler: unknown

const events = async () => {
  const body: any = await runLegacyJson(handler as any, { lat: '50.07', lon: '14.43' })
  return body.warnings.map((warning) => warning.event)
}

describe('warnings feed', () => {
  beforeEach(async () => {
    vi.resetModules()
    handler = (await import('./warnings')).default
    vi.useFakeTimers({ now: START })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('checks validity at the time of the request and keeps the feed through an outage', async () => {
    const fetchFeed = vi.fn<(url: string, init: any) => Promise<Response>>()
      .mockResolvedValueOnce(new Response(FEED, { headers: { 'Last-Modified': 'Thu, 24 Dec 2026 09:00:00 GMT' } }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
      .mockResolvedValue(new Response('down', { status: 502 }))
    vi.stubGlobal('fetch', fetchFeed)

    expect(await events()).toEqual(['Silný vítr'])
    vi.setSystemTime(START + 9 * MINUTE)
    expect(await events()).toEqual(['Silný vítr'])
    vi.setSystemTime(START + 11 * MINUTE)
    expect(await events()).toEqual(['Silný vítr', 'Náledí'])
    expect(fetchFeed.mock.calls[1][1].headers['If-Modified-Since']).toBe('Thu, 24 Dec 2026 09:00:00 GMT')

    vi.setSystemTime(START + 40 * MINUTE)
    expect(await events()).toEqual(['Náledí'])
    vi.setSystemTime(START + 72 * MINUTE)
    await expect(events()).rejects.toThrow()
  })

  it.each([
    ['an error page', '<html><body>Údržba</body></html>'],
    ['a file cut in the middle', FEED.slice(0, FEED.lastIndexOf('<info>') + 40)],
    ['an empty body', ''],
  ])('does not take %s with status 200 for a quiet day', async (_name, body) => {
    const both = START + 11 * MINUTE
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(FEED)).mockImplementation(async () => new Response(body)))
    expect(await events()).toEqual(['Silný vítr'])
    vi.setSystemTime(both)
    expect(await events()).toEqual(['Silný vítr', 'Náledí'])
  })

  it('shows the known warnings to everybody while the feed hangs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(FEED)).mockImplementation(() => new Promise(() => undefined)))
    await events()
    vi.setSystemTime(START + 11 * MINUTE)
    const { value, tookMs } = await onFakeClock(Promise.all([events(), events()]))
    expect(value).toEqual([['Silný vítr', 'Náledí'], ['Silný vítr', 'Náledí']])
    expect(tookMs).toBeLessThan(1000)
  })
})
