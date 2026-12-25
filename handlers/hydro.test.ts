import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { officialFloodState } from './hydro'

const NOW = Date.parse('2026-12-24T22:20:00Z')

// Rows of ČHMÚ's meta1.json: limits in cm at 10-12, in m³/s at 17-19, and which of them applies at 6.
const GAUGES = [
  ['0-203-1-098000', '098000', 'Bakov nad Jizerou', 'Jizera', 50.4836822, 14.927934, 'H', 'vodní stav', 'CM', 124, 480, 510, 540, 571, 'průtok', 'M3_S', 5.38, 154, 174, 329, 576, 1],
  ['0-203-1-091950', '091950', 'Sedmihorky', 'Libuňka', 50.5581139, 15.1955115, 'H', 'vodní stav', 'CM', 52, 235, 300, 360, 356, 'průtok', 'M3_S', 0.111, 10.3, 15.5, 26.9, 25, 0],
  ['0-203-1-236000', '236000', 'Dolní Libchava', 'Šporka', 50.6892712, 14.511949, 'H', 'vodní stav', 'CM', null, null, null, null, 306, 'průtok', 'M3_S', null, null, null, null, 36.7, 0],
  ['0-203-1-466000', '466000', 'Hubenov pod přehradou', 'Maršovský potok', 49.3919117, 15.4895316, 'Q', 'vodní stav', 'CM', 2.9, 45.9, 66.9, 93.9, 131.9, 'průtok', 'M3_S', 0.005, 2, 4, 7, 11.8, 0],
]

// Recorded on 24 December 2026, when no Czech river was in flood.
const POINTS = [
  { id: 'bakov-nad-jizerou-jizera', p: 81.4, h: 347, t: 5.2, z: 2, name: 'Jizera: Bakov nad Jizerou', lat: 50.4837, lng: 14.9279, old: false },
  { id: 'sedmihorky-libunka', p: 5.1, h: 147, t: 5.2, z: 3, name: 'Libuňka: Sedmihorky', lat: 50.5581, lng: 15.1955, old: false },
  { id: 'dolni-libchava-sporka', p: 3.7, h: 62, t: null, z: 3, name: 'Šporka: Dolní Libchava', lat: 50.6893, lng: 14.5119, old: false },
  { id: 'hubenov-pod-prehradou-marsovsky-potok', p: null, h: -7, t: null, z: 0, name: 'Maršovský potok: Hubenov pod přehradou', lat: 49.3919, lng: 15.4895, old: false },
]

const PEGEL = (longname: string, unit: string, value: number, timestamp: string) => ({
  uuid: longname,
  longname,
  latitude: 51.64,
  longitude: 7.38,
  water: { longname: 'LIPPE' },
  timeseries: [
    { shortname: 'W', unit, currentMeasurement: { value, timestamp }, characteristicValues: [{ shortname: 'MHW', value: 400 }] },
  ],
})

async function hydroAt(lat: number, lon: number, upstream: (url: string) => unknown) {
  vi.stubGlobal('fetch', async (url: string) => {
    const body = upstream(url)
    return body === undefined ? new Response(null, { status: 503 }) : Response.json(body)
  })
  vi.resetModules()
  const { default: handler } = await import('./hydro')
  let payload: any
  const res = {
    setHeader() {},
    status() {
      return this
    },
    json(body: unknown) {
      payload = body
    },
  }
  await handler({ method: 'GET', query: { lat: String(lat), lon: String(lon) } }, res)
  return payload
}

function czechFeeds(points: unknown[]) {
  return (url: string) => {
    if (url.includes('meta1.json')) return { data: { data: { values: GAUGES } } }
    if (url.includes('in-pocasi')) return { points }
    return undefined
  }
}

function marker(payload: any, name: string) {
  return payload.mapStations.find((station: { name: string }) => station.name === name)
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Czech flood levels', () => {
  it('come from ČHMÚ limits, not from the z field of In-počasí', async () => {
    const payload = await hydroAt(50.42, 14.91, czechFeeds(POINTS))
    expect(marker(payload, 'Bakov nad Jizerou')).toMatchObject({ height: 347, floodLevel: 0, spaPct: 72.3 })
    expect(marker(payload, 'Sedmihorky')).toMatchObject({ height: 147, floodLevel: 0, spaPct: 62.6 })
  })

  it('stay unknown where ČHMÚ publishes no limits or the needed reading is missing', async () => {
    const payload = await hydroAt(50.42, 14.91, czechFeeds(POINTS))
    expect(marker(payload, 'Dolní Libchava')).toMatchObject({ height: 62, floodLevel: null, spaPct: null })
    expect(marker(payload, 'Hubenov pod přehradou')).toMatchObject({ height: -7, floodLevel: null, spaPct: null })
  })

  it('still report a real flood', async () => {
    const flood = { ...POINTS[0], h: 515, z: 0 }
    const payload = await hydroAt(50.42, 14.91, czechFeeds([flood]))
    expect(marker(payload, 'Bakov nad Jizerou').floodLevel).toBe(2)
  })

  it('are judged by flow below a dam, whatever the height says', () => {
    const gauge = {
      limitsApplyToFlow: true,
      spaLimits: { spa1: 45.9, spa2: 66.9, spa3: 93.9 },
      flowLimits: { spa1: 2, spa2: 4, spa3: 7 },
    }
    expect(officialFloodState(gauge, 10, 4.5)).toMatchObject({ floodLevel: 2, spaPct: 225, spa1: null })
    expect(officialFloodState(gauge, 99, 0.1)).toMatchObject({ floodLevel: 0 })
  })

  it('are not shown for a gauge In-počasí marks as old', async () => {
    const payload = await hydroAt(50.42, 14.91, czechFeeds([{ ...POINTS[0], old: true }, POINTS[1]]))
    expect(marker(payload, 'Bakov nad Jizerou')).toBeUndefined()
    expect(marker(payload, 'Sedmihorky')).toBeDefined()
  })
})

describe('river level forecast', () => {
  const row = (dt: string, value: number) => ({ dt, value })
  const stationFile = (heights: number[], flows: number[]) => {
    const ahead = (values: number[]) => values.map((value, day) => row(`2026-12-${25 + day}T06:00:00Z`, value))
    return {
      objList: [
        {
          tsList: [
            { tsConID: 'H', tsData: [row('2026-12-24T22:10:00Z', 340)] },
            { tsConID: 'Q', tsData: [row('2026-12-24T22:10:00Z', 1.5)] },
            { tsConID: 'H_F', tsData: [row('2026-12-24T12:00:00Z', 338), ...ahead(heights)] },
            { tsConID: 'Q_F', tsData: [row('2026-12-24T12:00:00Z', 1.4), ...ahead(flows)] },
          ],
        },
      ],
    }
  }
  const bakovWith = async (file: unknown, gauge = GAUGES[0]) => {
    const requested: string[] = []
    const payload = await hydroAt(50.48, 14.93, (url) => {
      requested.push(url)
      if (url.includes('meta1.json')) return { data: { data: { values: [gauge] } } }
      return url.includes('/now/data/') ? file : undefined
    })
    return { forecast: payload.profiles[0].forecast, requested }
  }

  it('comes from the file with the measurements, with the flood level it reaches', async () => {
    const { forecast, requested } = await bakovWith(stationFile([420, 515, 470], [90, 180, 140]))
    expect(forecast).toMatchObject({ issuedAt: '2026-12-24T12:00:00Z', peak: { t: '2026-12-26T06:00:00Z', v: 515 }, floodLevel: 2 })
    expect(requested.filter((url) => url.includes('opendata.chmi.cz/hydrology/now/data'))).toHaveLength(1)
  })

  it('is judged by flow where the gauge is', async () => {
    const byFlow = [...GAUGES[0]]
    byFlow[6] = 'Q'
    expect((await bakovWith(stationFile([345, 350, 345], [90, 160, 140]), byFlow)).forecast.floodLevel).toBe(1)
  })

  it('is missing, and nothing else, for a gauge without one', async () => {
    const file = stationFile([], [])
    file.objList[0].tsList = file.objList[0].tsList.slice(0, 2)
    expect((await bakovWith(file)).forecast).toBeNull()
  })
})

describe('the flood forecast for the home page', () => {
  const NAMES: Record<string, string> = { '0-203-1-098000': 'Bakov nad Jizerou', far: 'Daleko', none: 'Bez předpovědi' }
  const gauge = (id: string, lat: number) => {
    const row = [...GAUGES[0]]
    ;[row[0], row[2], row[4], row[21]] = [id, NAMES[id], lat, id === 'none' ? 0 : 1]
    return row
  }
  // Bakov has 480, 510 and 540 cm as limits; the other two are 2 km and 40 km from it.
  const META = [gauge('0-203-1-098000', 50.4837), gauge('none', 50.5), gauge('far', 50.85)]
  const file = (measured: number, peak: number, measuredAt = '2026-12-24T22:10:00Z') => {
    const row = (dt: string, value: number) => ({ dt, value })
    const forecast = [row('2026-12-24T12:00:00Z', measured), row('2026-12-26T06:00:00Z', peak)]
    return { objList: [{ tsList: [{ tsConID: 'H', tsData: [row(measuredAt, measured)] }, { tsConID: 'H_F', tsData: forecast }] }] }
  }
  async function nearby(files: Record<string, unknown>) {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('meta1.json')) return Response.json({ data: { data: { values: META } } })
      const id = url.match(/data\/([^/]+)\.json$/)![1]
      asked.push(id)
      return files[id] ? Response.json(files[id]) : new Response(null, { status: 503 })
    })
    vi.resetModules()
    const { floodForecastNearby } = await import('./hydro')
    return { river: await floodForecastNearby(50.48, 14.93), asked }
  }

  it('is the statement of the gauge nearby, with its time and without the series', async () => {
    const { river, asked } = await nearby({ '0-203-1-098000': file(470, 515) })
    expect(river).toMatchObject({ name: 'Bakov nad Jizerou', river: 'Jizera', distance: 0, height: 470, time: '2026-12-24T22:10:00Z', floodLevel: 0, spa2: 510 })
    expect(river!.forecast).toEqual({ issuedAt: '2026-12-24T12:00:00Z', peak: { t: '2026-12-26T06:00:00Z', v: 515 }, floodLevel: 2 })
    expect(asked).toEqual(['0-203-1-098000'])
  })

  it('is null when no forecast gets that high, the level already applies, the reading is old or ČHMÚ does not answer', async () => {
    const files = [file(470, 475), file(515, 516), file(470, 515, '2026-12-24T12:10:00Z'), undefined]
    for (const answer of files) expect((await nearby({ '0-203-1-098000': answer })).river).toBeNull()
  })
})

describe('both pages', () => {
  const gauge = (id: string, name: string, km: number, hasForecast: boolean) => {
    const row = [...GAUGES[0]]
    ;[row[0], row[2], row[4], row[21]] = [id, name, 50 + km / 111.2, hasForecast ? 1 : 0]
    return row
  }
  // Like Zlín: the Morava with its forecast is further away than ten brooks without one.
  const META = [...Array.from({ length: 10 }, (_, index) => gauge(`brook-${index}`, `Potok ${index}`, index + 1, false)), gauge('morava', 'Spytihněv', 20, true)]
  const row = (dt: string, value: number) => ({ dt, value })
  const file = {
    objList: [
      {
        tsList: [
          { tsConID: 'H', tsData: [row('2026-12-24T22:10:00Z', 470)] },
          { tsConID: 'H_F', tsData: [row('2026-12-24T12:00:00Z', 470), row('2026-12-26T06:00:00Z', 515)] },
        ],
      },
    ],
  }
  const inPocasi = Array.from({ length: 12 }, (_, index) => ({ ...POINTS[1], id: `p-${index}`, name: `Potok: Tůň ${index}`, lat: 50 + (index + 0.5) / 111.2, lng: 14.927934 }))

  it('know the same flood forecast, however many gauges stand nearer', async () => {
    const upstream = (url: string) => {
      if (url.includes('meta1.json')) return { data: { data: { values: META } } }
      if (url.includes('in-pocasi')) return { points: inPocasi }
      return url.includes('/now/data/') ? file : undefined
    }
    const { profiles } = await hydroAt(50, 14.927934, upstream)
    const { floodForecastNearby } = await import('./hydro')
    const onHomePage = await floodForecastNearby(50, 14.927934)
    expect(onHomePage).toMatchObject({ name: 'Spytihněv', forecast: { floodLevel: 2 } })
    const onWaterPage = profiles.filter((station: { name: string }) => station.name === onHomePage!.name)
    expect(onWaterPage).toHaveLength(1)
    expect(onWaterPage[0].forecast).toMatchObject(onHomePage!.forecast)
    expect(profiles.filter((station: { source: string }) => station.source === 'in-pocasi').length).toBeGreaterThanOrEqual(4)
  })
})

describe('foreign gauges', () => {
  it('drops readings that are hours old or not in centimetres, and claims no flood stage', async () => {
    const stations = [
      PEGEL('HALTERN', 'cm', 420, '2026-12-24T23:00:00+01:00'),
      PEGEL('DEAD GAUGE', 'cm', 500, '2026-12-03T06:00:00+01:00'),
      PEGEL('WALTROP', 'm+NN', 56.56, '2026-12-24T23:00:00+01:00'),
    ]
    const payload = await hydroAt(51.64, 7.38, (url) => (url.includes('stations.json') ? stations : undefined))
    expect(payload.profiles.map((station: { name: string }) => station.name)).toEqual(['HALTERN'])
    expect(payload.profiles[0]).toMatchObject({ floodLevel: null, spaPct: 105, fillReference: 'MHW', spa1: null })
  })

  it('credits IMGW word for word as its terms demand, and only where a Polish gauge is shown', async () => {
    const gauge = { id_stacji: '150180060', stacja: 'Chałupki', rzeka: 'Odra', lat: '49.9213', lon: '18.3275', stan_wody: '148', stan_wody_data_pomiaru: '2026-12-24 22:00:00' }
    const withPoland = await hydroAt(49.92, 18.33, (url) => (url.includes('imgw.pl') ? [gauge] : czechFeeds(POINTS)(url)))
    expect(withPoland.profiles.map((station: { name: string }) => station.name)).toContain('Chałupki')
    expect(withPoland.attribution).toContain('IMGW-PIB. Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy.')
    expect(withPoland.attribution).toContain('Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.')

    const czechOnly = await hydroAt(50.48, 14.93, czechFeeds(POINTS))
    expect(czechOnly.attribution).not.toMatch(/IMGW|Instytut/)
  })

  it('reads the water level sensor of Irish stations, not their battery voltage', async () => {
    const feature = (sensor_ref: string, value: string) => ({
      geometry: { coordinates: [-7.57, 54.84] },
      properties: { station_ref: '0000001041', station_name: 'Sandy Mills', sensor_ref, value, datetime: '2026-12-24T22:15:00Z' },
    })
    const features = [feature('0003', '12.78'), feature('0002', '9.9'), feature('0001', '0.686')]
    const payload = await hydroAt(54.84, -7.57, (url) => (url.includes('waterlevel.ie') ? { features } : undefined))
    expect(payload.profiles.map((station: { height: number }) => station.height)).toEqual([68.6])
  })
})
