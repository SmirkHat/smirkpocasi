import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runLegacyJson } from '../src/server/runLegacyHandler'

const PRAHA = { lat: '50.07', lon: '14.43' }

beforeEach(() => {
  vi.resetModules()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const load = async (name: 'chmi-aqi' | 'aviation') =>
  name === 'chmi-aqi' ? (await import('./chmi-aqi')).default : (await import('./aviation')).default

describe('nationwide files', () => {
  it.each([[2, 200], [72, 502]])('takes air quality measured %i hours ago with status %i', async (hoursAgo, status) => {
    vi.resetModules()
    const program = { Measurements: [{ IdRegistration: 1, ComponentCode: 'PM10' }] }
    const station = { LocalityCode: 'ALIB', Name: 'Praha 4-Libuš', Localization: { LatAsNumber: 50.007, LonAsNumber: 14.446 }, MeasuringPrograms: [program] }
    vi.stubGlobal('fetch', async (url: string) =>
      String(url).includes('metadata')
        ? Response.json({ data: { Localities: [station] } })
        : new Response(`id, start, type, value\r\n1, ${new Date(Date.now() - hoursAgo * 3600_000).toISOString()}, 8, 110\r\n`),
    )
    const { runLegacyHandler } = await import('../src/server/runLegacyHandler')
    expect(await runLegacyHandler((await load('chmi-aqi')) as any, { lat: '50.075', lon: '14.438' })).toMatchObject({ status })
  })

  it('does not keep an empty air quality station list for a day', async () => {
    const station = {
      LocalityCode: 'ALIB',
      Name: 'Praha 4-Libuš',
      Localization: { LatAsNumber: 50.007, LonAsNumber: 14.446 },
      MeasuringPrograms: [{ Measurements: [{ IdRegistration: 1, ComponentCode: 'PM10' }] }],
    }
    const lists = [{ data: { Localities: [] } }, { data: { Localities: [station] } }]
    vi.stubGlobal('fetch', async (url: string) =>
      String(url).includes('metadata')
        ? Response.json(lists.shift())
        : new Response(`id, start, type, value\r\n1, ${new Date(Date.now() - 2 * 3600_000).toISOString()}, 8, 21.5\r\n`),
    )
    const handler: any = await load('chmi-aqi')
    await expect(runLegacyJson(handler, PRAHA)).rejects.toThrow()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
    expect(await runLegacyJson(handler, PRAHA)).toMatchObject({ pm10: 21.5 })
    vi.restoreAllMocks()
  })

  it('uses the newest of two reports for one airport', async () => {
    const reports = [
      { icaoId: 'LKPR', reportTime: '2026-12-24T21:35:00.000Z', temp: 5 },
      { icaoId: 'LKPR', reportTime: '2026-12-24T21:30:00.000Z', temp: 4 },
    ]
    vi.stubGlobal('fetch', async () => Response.json(reports))
    const handler: any = await load('aviation')
    expect(await runLegacyJson(handler, PRAHA)).toMatchObject({ metar: { temp: 5 } })
  })
})
