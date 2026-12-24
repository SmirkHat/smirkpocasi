import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler from './yr'
import { runLegacyJson } from '../src/server/runLegacyHandler'

const at = (time: string) => Date.parse(`2026-12-24T${time}Z`)
const ask = (lat: string) => runLegacyJson(handler as any, { lat, lon: '14.43' })

function stubUpstream(expires: string | null) {
  const upstream = vi.fn(async () => Response.json({ properties: {} }, { headers: expires ? { Expires: expires } : {} }))
  vi.stubGlobal('fetch', upstream)
  return upstream
}

describe('/api/yr', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(at('21:10:00'))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('does not ask MET Norway again before Expires', async () => {
    const upstream = stubUpstream('Thu, 24 Dec 2026 21:40:00 GMT')
    await ask('50.01')
    vi.mocked(Date.now).mockReturnValue(at('21:39:59'))
    await ask('50.01')
    expect(upstream).toHaveBeenCalledTimes(1)
    vi.mocked(Date.now).mockReturnValue(at('21:40:00'))
    await ask('50.01')
    expect(upstream).toHaveBeenCalledTimes(2)
  })

  it('drops the copy when the hour it starts with is over', async () => {
    const upstream = stubUpstream('Thu, 24 Dec 2026 22:15:00 GMT')
    await ask('50.02')
    vi.mocked(Date.now).mockReturnValue(at('22:00:00'))
    await ask('50.02')
    expect(upstream).toHaveBeenCalledTimes(2)
  })

  it('keeps nothing when the upstream sends no lifetime', async () => {
    const upstream = stubUpstream(null)
    await ask('50.03')
    await ask('50.03')
    expect(upstream).toHaveBeenCalledTimes(2)
  })
})
