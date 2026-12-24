import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler from './warnings'
import { runLegacyJson } from '../src/server/runLegacyHandler'

const MINUTE = 60_000
const START = Date.parse('2026-12-24T12:00:00Z')

const info = (event: string, onset: string, expires: string) => `<info><language>cs</language><event>${event}</event>
  <severity>Severe</severity><certainty>Likely</certainty><onset>${onset}</onset><expires>${expires}</expires>
  <area><areaDesc>Hlavní město Praha</areaDesc>
    <geocode><valueName>CISORP</valueName><value>1100</value></geocode></area></info>`
const FEED = `<alert>${info('Silný vítr', '2026-12-24T10:00:00Z', '2026-12-24T12:30:00Z')}
  ${info('Náledí', '2026-12-24T12:10:00Z', '2026-12-24T20:00:00Z')}</alert>`

const events = async () => {
  const body: any = await runLegacyJson(handler as any, { lat: '50.07', lon: '14.43' })
  return body.warnings.map((warning) => warning.event)
}

describe('warnings feed', () => {
  let now = START

  beforeEach(() => {
    vi.spyOn(Date, 'now').mockImplementation(() => now)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('checks validity at the time of the request and keeps the feed through an outage', async () => {
    const fetchFeed = vi.fn<(url: string, init: any) => Promise<Response>>()
      .mockResolvedValueOnce(new Response(FEED, { headers: { 'Last-Modified': 'Thu, 24 Dec 2026 09:00:00 GMT' } }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }))
      .mockResolvedValue(new Response('down', { status: 502 }))
    vi.stubGlobal('fetch', fetchFeed)

    expect(await events()).toEqual(['Silný vítr'])
    now = START + 9 * MINUTE
    expect(await events()).toEqual(['Silný vítr'])
    now = START + 11 * MINUTE
    expect(await events()).toEqual(['Silný vítr', 'Náledí'])
    expect(fetchFeed.mock.calls[1][1].headers['If-Modified-Since']).toBe('Thu, 24 Dec 2026 09:00:00 GMT')

    now = START + 40 * MINUTE
    expect(await events()).toEqual(['Náledí'])
    now = START + 72 * MINUTE
    await expect(events()).rejects.toThrow()
  })
})
