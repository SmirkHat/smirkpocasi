import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const area = {
  properties: { id: 'AT-07-19', start_date: '2022-10-01' },
  geometry: {
    type: 'MultiPolygon',
    coordinates: [[
      [[10, 47], [12, 47], [12, 48], [10, 48], [10, 47]],
      [[10.5, 47.2], [11, 47.2], [11, 47.5], [10.5, 47.5], [10.5, 47.2]],
    ]],
  },
}
const bulletin = {
  source: { provider: { name: 'LWD Tirol' } },
  regions: [{ regionID: 'AT-07-19', name: 'Glockturm Group' }],
  publicationTime: '2026-12-31T07:00:00Z',
  validTime: { startTime: '2026-12-30T16:00:00Z', endTime: '2026-12-31T16:00:00Z' },
  dangerRatings: [{ mainValue: 'moderate' }, { mainValue: 'considerable' }],
}

function sources(bulletins: unknown[], features: unknown[] = [area]) {
  const request = vi.fn(async (url: string) => {
    if (url.startsWith('https://regions.avalanches.org/')) return Response.json({ features })
    if (url.endsWith('2026-12-31-AT-07.json')) return Response.json({ bulletins })
    return new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', request)
  return request
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-31T15:59:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Avalanche danger in Austria', () => {
  it('respects polygon holes, expired borders and the coverage of the licence', async () => {
    const request = sources([bulletin], [area, { ...area, properties: { id: 'AT-07-18', end_date: '2026-12-31' } }])
    const { foreignAvalanche } = await import('./foreignAvalanche')
    expect(await foreignAvalanche(50.7, 15.5)).toBeNull()
    expect(await foreignAvalanche(49.2, 20.1)).toBeNull()
    expect(await foreignAvalanche(47.7, 14.3)).toBeNull()
    expect(request).not.toHaveBeenCalled()
    expect(await foreignAvalanche(47.3, 10.8)).toBeNull()
    expect(request).toHaveBeenCalledTimes(1)
    expect(await foreignAvalanche(47.3, 11.5)).toMatchObject({ maximum: 3, province: 'Tyrolsko' })
  })

  it('uses the latest valid correction and drops it immediately when it expires, even in cache', async () => {
    sources([
      bulletin,
      { ...bulletin, publicationTime: '2026-12-31T10:00:00Z', dangerRatings: [{ mainValue: 'high' }] },
      { ...bulletin, publicationTime: '2026-12-31T16:15:00Z' },
      { ...bulletin, publicationTime: '2026-12-31T11:00:00Z', validTime: { ...bulletin.validTime, startTime: '2026-12-31T15:59:30Z' } },
    ])
    const { foreignAvalanche } = await import('./foreignAvalanche')
    expect(await foreignAvalanche(47.3, 11.5)).toMatchObject({ maximum: 4, region: 'Glockturm Group', provider: 'LWD Tirol' })
    vi.setSystemTime(new Date('2026-12-31T16:00:00Z'))
    expect(await foreignAvalanche(47.3, 11.5)).toBeNull()
  })

  it('covers South Tyrol and Trentino under the same licence', async () => {
    const southTyrolArea = {
      properties: { id: 'IT-32-BZ-01', start_date: '2022-10-01' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [[[[11.0, 46.4], [12.0, 46.4], [12.0, 47.0], [11.0, 47.0], [11.0, 46.4]]]],
      },
    }
    const southTyrolBulletin = {
      source: { provider: { name: 'AINEVA Provinz Bozen / Provincia Bolzano' } },
      regions: [{ regionID: 'IT-32-BZ-01', name: 'Ortler' }],
      publicationTime: '2026-12-31T07:00:00Z',
      validTime: { startTime: '2026-12-30T16:00:00Z', endTime: '2026-12-31T16:00:00Z' },
      dangerRatings: [{ mainValue: 'considerable' }],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('IT-32-BZ_micro-regions')) return Response.json({ features: [southTyrolArea] })
      if (url.endsWith('2026-12-31-IT-32-BZ.json')) return Response.json({ bulletins: [southTyrolBulletin] })
      return new Response(null, { status: 404 })
    }))
    const { foreignAvalanche } = await import('./foreignAvalanche')
    expect(await foreignAvalanche(46.7, 11.5)).toMatchObject({
      country: 'Itálie',
      timeZone: 'Europe/Rome',
      province: 'Jižní Tyrolsko',
      region: 'Ortler',
      maximum: 3,
    })
  })

  it('does not turn a missing rating into an all-clear or fall back to a superseded bulletin', async () => {
    sources([bulletin, { ...bulletin, publicationTime: '2026-12-31T09:00:00Z', dangerRatings: [{ mainValue: 'no_rating' }] }])
    const { foreignAvalanche } = await import('./foreignAvalanche')
    expect(await foreignAvalanche(47.3, 11.5)).toBeNull()
  })
})
