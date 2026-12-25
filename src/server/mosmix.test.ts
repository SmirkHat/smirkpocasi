import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STATIONS } from './benchmark/config'
import { blendStations, fetchMosmix, parseMosmix, stationsAround, unzipOnlyFile } from './mosmix'
import type { StationForecast } from './mosmix'
import { kmlElement, kmz, mosmixFile, runOf } from './mosmix.testing'

const ISSUED = '2026-12-24T21:00:00.000Z'
const PRAHA = { lat: 50.1, lon: 14.255, elevation: 364 }

function kml({ issued = ISSUED, kelvin = [277.45, 277.65], wind = ['3.00', '-'], rain = ['0.10', '0.00'] } = {}) {
  return `<dwd:IssueTime>${issued}</dwd:IssueTime>
    <dwd:TimeStep>2026-12-24T22:00:00.000Z</dwd:TimeStep><dwd:TimeStep>2026-12-24T23:00:00.000Z</dwd:TimeStep>
    ${kmlElement('E_TTT', [9, 9])}${kmlElement('TTT', kelvin)}${kmlElement('FF', wind)}${kmlElement('RR1c', rain)}`
}

const forecast = (hours: Record<string, number | null>) =>
  ({
    issuedAt: 0,
    hours: new Map(Object.entries(hours).map(([time, temperature]) => [time, { temperature, windSpeed: null, precipitation: null }])),
  }) as unknown as StationForecast

describe('MOSMIX file', () => {
  it('is unzipped and read in °C and km/h, with a gap where DWD has no value', () => {
    const { issuedAt, hours } = parseMosmix(unzipOnlyFile(kmz(kml())).toString('latin1'))
    expect(new Date(issuedAt).toISOString()).toBe(ISSUED)
    const [first, second] = [...hours.values()]
    expect(first.temperature).toBeCloseTo(4.3)
    expect(first.windSpeed).toBeCloseTo(10.8)
    expect(second).toMatchObject({ windSpeed: null, precipitation: 0 })
  })

  it('is read in the units and weather codes of the page', () => {
    const at = Date.parse(ISSUED)
    const file = mosmixFile(at, { PPPP: () => 102_460, R101: () => 13, Neff: () => '-', ww: (time) => (time === at + 3_600_000 ? 49 : 69) })
    const [first, second] = [...parseMosmix(unzipOnlyFile(file).toString('latin1')).hours.values()]
    expect(first).toMatchObject({ pressure: 1024.6, precipitationProbability: 13, cloudCover: null, windDirection: 270, windGust: 18, weatherCode: 48 })
    // Sleet: 69 is not a code the page can draw.
    expect(second.weatherCode).toBe(63)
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

  it('gives the benchmark the three values it has always stored', () => {
    const [hour] = blendStations([{ forecast: forecast({ '2026-12-25T00:00:00.000Z': 4 }), weight: 1, warmer: 0 }])
    expect(Object.keys(hour)).toEqual(['time', 'temperature', 'windSpeed', 'precipitation'])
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

describe('forecast from the files in memory', () => {
  const HOUR = 3_600_000
  /** Friday 25 December 2026, 17:30 in Praha: the run of 15:00 UTC is out and starts at 17:00. */
  const NOW = Date.parse('2026-12-25T16:30:00Z')
  const MIDNIGHT = Date.parse('2026-12-24T23:00:00Z')
  let asked: string[] = []

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers({ now: NOW })
    asked = []
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function serve(elements: Parameters<typeof mosmixFile>[1] = {}, answer = (_url: string): Response | null => null) {
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url.split('/').at(-1)!)
      return answer(url) ?? new Response(new Uint8Array(mosmixFile(runOf(url, Date.now()), elements)))
    })
  }

  async function atHand(place = PRAHA) {
    const { mosmixArrival } = await import('./mosmix')
    const { mosmixAtHand } = await import('./mosmixForecast')
    const before = mosmixAtHand(place)
    await mosmixArrival(place)
    return { before, forecast: mosmixAtHand(place) }
  }

  it('does not wait for a download, only starts it', async () => {
    serve()
    const { before, forecast } = await atHand()
    expect(before).toBeNull()
    expect(forecast).toMatchObject({ timezone: 'Europe/Prague', utc_offset_seconds: 3600, elevation: PRAHA.elevation })
    expect(asked.filter((file) => file.includes('LATEST'))).toHaveLength(4)
  })

  it('covers today from midnight, with the hours that are over from the run of the last night', async () => {
    serve({ TTT: (time) => 273.15 + (time - MIDNIGHT) / HOUR })
    const { forecast } = await atHand({ lat: 50.1, lon: 14.25, elevation: 380 })
    expect(asked).toContain('MOSMIX_L_2026122421_11518.kmz')
    const { time, temperature_2m: temperature } = forecast!.hourly
    expect(time.slice(0, 2)).toEqual(['2026-12-25T00:00', '2026-12-25T01:00'])
    expect(time).toHaveLength(8 * 24 + 1)
    expect(new Set(time).size).toBe(time.length)
    expect(temperature[1]! - temperature[0]!).toBeCloseTo(1)
    expect(temperature[20]! - temperature[16]!).toBeCloseTo(4)
  })

  it('says nothing while the morning of today is missing, or its maximum would be the one of the evening', async () => {
    serve({}, (url) => (url.includes('LATEST') ? null : new Response('', { status: 503 })))
    expect((await atHand()).forecast).toBeNull()
  })

  it('needs no night run in the hours that the newest run covers from midnight', async () => {
    vi.setSystemTime('2026-12-25T23:30:00Z')
    serve({}, (url) => (url.includes('LATEST') ? null : new Response('', { status: 503 })))
    expect((await atHand()).forecast?.hourly.time[0]).toBe('2026-12-26T00:00')
  })

  it('finds the night run of a summer day, which starts an hour earlier in UTC', async () => {
    vi.setSystemTime('2026-07-10T12:00:00Z')
    serve()
    const { forecast } = await atHand()
    expect(asked).toContain('MOSMIX_L_2026070921_11518.kmz')
    expect(forecast).toMatchObject({ utc_offset_seconds: 7200 })
    expect(forecast!.hourly.time[0]).toBe('2026-07-10T00:00')
  })

  it('says nothing about places that no station is close to', async () => {
    serve()
    expect((await atHand({ lat: 52.52, lon: 13.4, elevation: 40 })).forecast).toBeNull()
    expect(asked).toEqual([])
  })

  it('turns the rain of the stations below into snow on a mountain', async () => {
    serve({ TTT: () => 275.15, Td: () => 274, RR1c: () => 1, ww: () => 63 })
    expect((await atHand({ lat: 50.1, lon: 14.25, elevation: 380 })).forecast!.hourly.weather_code[5]).toBe(63)
    const mountain = (await atHand({ lat: 50.1, lon: 14.25, elevation: 900 })).forecast!.hourly
    expect(mountain.weather_code[5]).toBe(73)
    expect(mountain.dew_point_2m[5]!).toBeLessThanOrEqual(mountain.temperature_2m[5]!)
  })

  it('draws the sky from the average cloud cover and fog only where nobody sees a kilometre', async () => {
    serve({ Neff: () => 30, ww: () => 45 })
    expect((await atHand()).forecast!.hourly.weather_code[5]).toBe(1)
    vi.resetModules()
    serve({ Neff: () => 100, VV: () => 300 })
    expect((await atHand()).forecast!.hourly.weather_code[5]).toBe(45)
  })

  it('is kept fresh a few files at a time, and only when DWD has renewed them', async () => {
    let running = 0
    let most = 0
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url.split('/').at(-1)!)
      most = Math.max(most, (running += 1))
      await new Promise((resolve) => setTimeout(resolve, 200))
      running -= 1
      return new Response(new Uint8Array(mosmixFile(runOf(url, Date.now()))))
    })
    const { keepMosmixFresh } = await import('./mosmix')
    const { mosmixAtHand } = await import('./mosmixForecast')
    const healthChecksFor = async (hours: number) => {
      asked = []
      for (let check = 0; check < hours * 120; check += 1) {
        keepMosmixFresh()
        await vi.advanceTimersByTimeAsync(30_000)
      }
      return asked.length
    }
    const stations = (await healthChecksFor(1)) / 2
    expect(most).toBe(4)
    expect(stations).toBeGreaterThan(45)
    expect(mosmixAtHand(PRAHA)).not.toBeNull()

    // 18:30 to 23:00 in Praha, then the run of 21:00 UTC, then the one of 3:00 with a new night run.
    expect(await healthChecksFor(4)).toBe(0)
    expect(await healthChecksFor(3)).toBe(stations)
    expect(await healthChecksFor(6)).toBe(2 * stations)
  })
})
