import { deflateRawSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STATIONS } from './benchmark/config'
import { blendStations, fetchMosmix, parseMosmix, stationsAround, unzipOnlyFile } from './mosmix'
import type { StationForecast } from './mosmix'

const ISSUED = '2026-12-24T21:00:00.000Z'
const PRAHA = { lat: 50.1, lon: 14.255, elevation: 364 }

function kml({ issued = ISSUED, kelvin = [277.45, 277.65], wind = ['3.00', '-'], rain = ['0.10', '0.00'] } = {}) {
  const element = (name: string, values: (string | number)[]) =>
    `<dwd:Forecast dwd:elementName="${name}">\n<dwd:value>      ${values.join('     ')} </dwd:value></dwd:Forecast>`
  return `<dwd:IssueTime>${issued}</dwd:IssueTime>
    <dwd:TimeStep>2026-12-24T22:00:00.000Z</dwd:TimeStep><dwd:TimeStep>2026-12-24T23:00:00.000Z</dwd:TimeStep>
    ${element('E_TTT', [9, 9])}${element('TTT', kelvin)}${element('FF', wind)}${element('RR1c', rain)}`
}

/** A zip as DWD sends it, with one deflated file. */
function kmz(text: string) {
  const name = Buffer.from('a.kml')
  const data = deflateRawSync(Buffer.from(text, 'latin1'))
  const entry = Buffer.alloc(30)
  entry.writeUInt32LE(0x04034b50, 0)
  entry.writeUInt16LE(name.length, 26)
  const directory = Buffer.alloc(46)
  directory.writeUInt32LE(0x02014b50, 0)
  directory.writeUInt16LE(8, 10)
  directory.writeUInt32LE(data.length, 20)
  directory.writeUInt16LE(name.length, 28)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt32LE(entry.length + name.length + data.length, 16)
  return Buffer.concat([entry, name, data, directory, name, end])
}

const forecast = (hours: Record<string, number | null>): StationForecast => ({
  issuedAt: 0,
  hours: new Map(Object.entries(hours).map(([time, temperature]) => [time, { temperature, windSpeed: null, precipitation: null }])),
})

describe('MOSMIX file', () => {
  it('is unzipped and read in °C and km/h, with a gap where DWD has no value', () => {
    const { issuedAt, hours } = parseMosmix(unzipOnlyFile(kmz(kml())).toString('latin1'))
    expect(new Date(issuedAt).toISOString()).toBe(ISSUED)
    const [first, second] = [...hours.values()]
    expect(first.temperature).toBeCloseTo(4.3)
    expect(first.windSpeed).toBeCloseTo(10.8)
    expect(second).toMatchObject({ windSpeed: null, precipitation: 0 })
  })

  it('is refused when it unpacks to far more than a forecast', () => {
    const bomb = kmz(' '.repeat(6_000_000))
    expect(bomb.length).toBeLessThan(10_000)
    expect(() => unzipOnlyFile(bomb)).toThrow()
  })

  it('is refused when it is cut off or holds something else', () => {
    expect(() => unzipOnlyFile(kmz(kml()).subarray(0, 100))).toThrow()
    expect(() => parseMosmix('<html>Service unavailable</html>')).toThrow()
    expect(() => parseMosmix(kml({ kelvin: [277] }))).toThrow()
  })
})

describe('stations around a place', () => {
  it('starts with the station of the place itself', () => {
    expect(stationsAround(PRAHA)[0].id).toBe('11518')
  })

  it('can leave the own station out, to see what a place without one gets', () => {
    const around = stationsAround(PRAHA, { farther: 10 })
    expect(around).toHaveLength(4)
    expect(around.every(({ km }) => km >= 10)).toBe(true)
  })

  it('leaves out the own station of every benchmark place, but only that one', () => {
    for (const station of STATIONS) {
      const place = { ...station, elevation: 300 }
      const left = stationsAround(place, { farther: 10 }).map(({ id }) => id)
      expect(left).not.toContain(station.id)
    }
  })

  it('prefers a station at a similar altitude to a closer one on a hill', () => {
    const [valley, summit] = [250, 1324].map((elevation) => stationsAround({ lat: 49.6, lon: 18.35, elevation })[0].id)
    expect(valley).toBe('11782')
    expect(summit).toBe('11787')
  })
})

describe('blend of stations', () => {
  it('weighs closer stations more and moves each temperature to the altitude of the place', () => {
    const [hour] = blendStations([
      { forecast: forecast({ '2026-12-25T00:00:00.000Z': 4 }), weight: 3, warmer: 0 },
      { forecast: forecast({ '2026-12-25T00:00:00.000Z': 0 }), weight: 1, warmer: 2 },
    ])
    expect(hour.temperature).toBe(3.5)
  })

  it('matches hours by time and fills a gap of one station from the others', () => {
    const hours = blendStations([
      { forecast: forecast({ '2026-12-25T01:00:00.000Z': null, '2026-12-25T02:00:00.000Z': 5 }), weight: 1, warmer: 0 },
      { forecast: forecast({ '2026-12-25T00:00:00.000Z': 1, '2026-12-25T01:00:00.000Z': 2 }), weight: 1, warmer: 0 },
    ])
    expect(hours.map(({ temperature }) => temperature)).toEqual([1, 2, 5])
  })
})

describe('download', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime('2026-12-25T01:20:00Z')
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('happens once per station and run, however many places ask', async () => {
    const files: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      files.push(url)
      return new Response(kmz(kml()))
    })
    await Promise.all([fetchMosmix(PRAHA), fetchMosmix({ ...PRAHA, lat: 50.11 })])
    await fetchMosmix(PRAHA)
    expect(files).toHaveLength(4)

    vi.setSystemTime('2026-12-25T04:10:00Z')
    await fetchMosmix(PRAHA)
    expect(files).toHaveLength(4)

    vi.setSystemTime('2026-12-25T04:30:00Z')
    await fetchMosmix(PRAHA)
    expect(files).toHaveLength(8)
  })

  it('goes on without a station that does not answer, and fails without any', async () => {
    const ostrava = { lat: 49.7, lon: 18.1, elevation: 253 }
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('11782') ? new Response('', { status: 404 }) : new Response(kmz(kml())),
    )
    expect((await fetchMosmix(ostrava)).steps).toHaveLength(2)

    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    await expect(fetchMosmix({ lat: 48.67, lon: 21.22, elevation: 230 })).rejects.toThrow()
  })
})
