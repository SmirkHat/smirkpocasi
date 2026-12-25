import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { orpCodeAt } from './orpAreas'

const NOW = Date.parse('2026-12-24T08:00:00+01:00')

function info(event: string, areas: Array<[string, number[]]>, { onset = '2026-12-24T03:00:00+01:00', expires = '2026-12-24T12:00:00+01:00' } = {}) {
  const blocks = areas.map(([name, codes]) => {
    const geocodes = codes.map((code) => `
      <geocode><valueName>CISORP</valueName><value>${code}</value></geocode>
      <geocode><valueName>EMMA_ID</valueName><value>CZ0${code}</value></geocode>`)
    return `<area><areaDesc>${name}</areaDesc>${geocodes.join('')}</area>`
  })
  return `<info><language>cs</language><event>${event}</event><severity>Moderate</severity><certainty>Likely</certainty>
    <onset>${onset}</onset><expires>${expires}</expires>${blocks.join('')}</info>`
}

// The wind warning is the one ČHMÚ published for 24 December 2026, the others follow the same feed's area names.
const FEED = `<alert>
  ${info('Silný vítr', [['Ústecký kraj (Chomutov, Kadaň, Podbořany)', [4203, 4204, 4210]]])}
  ${info('Smogová situace', [['Aglomerace Praha', [1100]]])}
  ${info('Vydatný déšť', [['Středočeský kraj', [2109, 2114]]])}
  ${info('Silné bouřky', [['Hlavní město Praha', [1100]]], { onset: '2026-12-25T03:00:00+01:00', expires: '2026-12-25T09:00:00+01:00' })}
  ${info('Silné sněžení', [['Hlavní město Praha', [1100]]], { onset: '2026-12-26T09:00:00+01:00', expires: '2026-12-26T20:00:00+01:00' })}
  ${info('Ledovka', [['Hlavní město Praha', [1100]]], { onset: '2026-12-26T06:00:00+01:00', expires: '2026-12-26T12:00:00+01:00' })}
  ${info('Námraza', [['Hlavní město Praha', [1100]]], { onset: '2026-12-24T01:00:00+01:00', expires: '2026-12-24T07:00:00+01:00' })}
</alert>`

async function eventsAt(lat: number, lon: number) {
  vi.resetModules()
  const { default: handler } = await import('./warnings')
  let body: any
  const res = {
    setHeader() {},
    status() {
      return this
    },
    json(payload: unknown) {
      body = payload
    },
  }
  await handler({ query: { lat: String(lat), lon: String(lon) } }, res)
  return body.warnings.map((warning: { event: string }) => warning.event)
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
  vi.stubGlobal('fetch', async () => new Response(FEED))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('warnings for a place', () => {
  it('shows a warning in the districts it was issued for', async () => {
    expect(await eventsAt(50.46, 13.417)).toEqual(['Silný vítr'])
  })

  it('does not spread it over the rest of the region or to its neighbours', async () => {
    expect(await eventsAt(50.782, 14.215)).toEqual([])
    expect(await eventsAt(50.351, 14.474)).toEqual(['Vydatný déšť'])
  })

  it('shows smog warnings, whose areas are not named after a region', async () => {
    expect(await eventsAt(50.075, 14.438)).toContain('Smogová situace')
  })

  it('announces what starts within 48 hours and drops what is over', async () => {
    expect(await eventsAt(50.075, 14.438)).toEqual(['Smogová situace', 'Silné bouřky', 'Ledovka'])
  })

  it('shows nothing abroad', async () => {
    expect(await eventsAt(48.15, 17.11)).toEqual([])
  })
})

describe('district lookup', () => {
  it.each([
    ['Praha', 50.075, 14.438, 1100],
    ['Černošice, whose district surrounds Praha', 49.96, 14.32, 2105],
    ['Brno', 49.195, 16.607, 6203],
    ['Jihlava', 49.396, 15.587, 6105],
    ['Harrachov, right at the Polish border', 50.772, 15.431, 5108],
    ['Drážďany', 51.05, 13.74, null],
  ])('%s', (_name, lat, lon, code) => {
    expect(orpCodeAt(lat, lon)).toBe(code)
  })
})
