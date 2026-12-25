import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeInpocasiStation } from '../src/api/normalizers/inpocasi'
import { normalizeNeighborStation } from '../src/api/normalizers/neighborStation'
import { PROVIDERS } from '../src/config/providers'
import { buildCurrentRain, buildResult, publicSource } from '../src/utils/consensusCore'
import geosphere from './geosphere'
import imgw from './imgw'
import inpocasi from './inpocasi-stations'

const NOW = Date.parse('2026-12-24T21:50:00Z')
/** One answer for all tests, because the handler keeps it in memory. */
const polish = (kod_stacji: string, nazwa_stacji: string, lat: string | null, lon: string | null, wysokosc_npm: string | null, temperatura_powietrza: string | null, time = '2026-12-24 21:00:00') => ({
  kod_stacji, nazwa_stacji, lat, lon, wysokosc_npm, temperatura_powietrza, temperatura_powietrza_data: temperatura_powietrza && time,
  wilgotnosc_wzgledna: '90', wilgotnosc_wzgledna_data: '2026-12-24 21:20:00', opad_10min: '0.8', opad_10min_data: '2026-12-24 21:20:00', wiatr_srednia_predkosc: '2', wiatr_srednia_predkosc_data: '2026-12-24 21:20:00',
})
const POLISH_STATIONS = [
  polish('350160520', 'KŁODZKO', '50.436944', '16.614167', '356', '5.3'),
  polish('350150510', 'ŚNIEŻKA', '50.736389', '15.739722', '1603', '-1.5'),
  polish('250150170', 'JAKUSZYCE', '50.823056', '15.441944', '855', '0.7'),
  polish('250150150', 'SZKLARSKA PORĘBA', '50.834444', '15.529167', '648', '2.7'),
  polish('250150530', 'ŚWIERADÓW-ZDRÓJ II ', '50.905833', '15.325556', '595', '0'),
  { ...polish('250160520', 'LĄDEK-ZDRÓJ', '50.339167', '16.8575', '450', '3.5'), wilgotnosc_wzgledna_data: '2026-06-29 08:10:00', wiatr_srednia_predkosc_data: '2026-05-27 08:20:00' },
  polish('250150250', 'PAPROTKI', '50.726667', '15.948056', '543', '3.4', '2025-10-21 08:10:00'),
  polish('250150990', 'BEZ WYSOKOŚCI', '50.82', '15.44', null, '9'),
  polish('250161110', 'BEZ POŁOŻENIA', null, null, null, '9'),
  polish('250150991', 'TYLKO DESZCZ', '50.82', '15.44', '850', null),
]

async function answer(handler: any, lat: number, lon: number, upstream: (url: string) => unknown) {
  vi.stubGlobal('fetch', async (url: string) => Response.json(upstream(url)))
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
  await handler({ method: 'GET', url: `http://local/?lat=${lat}&lon=${lon}`, query: {} }, res)
  return body
}

beforeEach(() => {
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('station rain', () => {
  it('scales the ten-minute GeoSphere gauge to an hour', async () => {
    const data = (value: number) => ({ data: [value] })
    const body = await answer(geosphere, 48.805, 16.638, (url) =>
      url.includes('/metadata')
        ? { stations: [{ id: 11032, name: 'POYSDORF', lat: 48.669, lon: 16.637, altitude: 198 }] }
        : {
            timestamps: ['2026-12-24T21:40+00:00'],
            features: [{ properties: { parameters: { TL: data(4.6), RR: data(0.5) } } }],
          },
    )
    const rain = buildCurrentRain([publicSource({ id: 'geosphere' }, normalizeNeighborStation(body), 'ok')], NOW)
    expect(rain.observedMm60).toBeCloseTo(3)
  })

  it('leaves Polish rain out, because the rules for gauges were checked with the Czech ones only', async () => {
    const body = await answer(imgw, 50.434, 16.617, () => POLISH_STATIONS)
    const source = publicSource({ id: 'imgw' }, normalizeNeighborStation(body), 'ok')
    expect(source.temperature).toBe(5.3)
    expect(source.attribution).toMatch(/^Źródłem pochodzenia danych jest Instytut .* zostały przetworzone\.$/)
    expect(buildCurrentRain([source], NOW).state).toBe('unknown')
  })

  it('does not show the In-počasí total since midnight as rain falling now', async () => {
    const points = [{ id: 'praha_karlov', name: 'Praha - Karlov', lat: '50.0691', lng: '14.4276', t: 5.2, h: 84, p: 3.2 }]
    const body = await answer(inpocasi, 50.075, 14.438, () => ({ points }))
    const source = publicSource({ id: 'inpocasi' }, normalizeInpocasiStation(body), 'ok')
    expect(source.precipitation).toBeNull()
    expect(source.weatherCode).toBeNull()
  })
})

describe('Polish stations', () => {
  it('offers the three closest that measured lately and say how high they stand', async () => {
    const body = await answer(imgw, 50.822, 15.44, () => POLISH_STATIONS)
    const { stations } = normalizeNeighborStation(body)
    expect(stations.map(({ stationName, elevation, temperature, observedAt }: any) => [stationName, elevation, temperature, observedAt])).toEqual([
      ['Jakuszyce', 855, 0.7, '2026-12-24T21:00:00.000Z'],
      ['Szklarska Poręba', 648, 2.7, '2026-12-24T21:00:00.000Z'],
      ['Świeradów-Zdrój II', 595, 0, '2026-12-24T21:00:00.000Z'],
    ])
  })

  it('drops humidity and wind that are months older than the temperature they come with', async () => {
    const current = normalizeNeighborStation(await answer(imgw, 50.25, 16.9, () => POLISH_STATIONS))
    expect(current).toMatchObject({ stationName: 'Lądek-Zdrój', temperature: 3.5, humidity: null, dewPoint: null, windSpeed: null })
    expect(current.stations[0]).toMatchObject({ stationName: 'Lądek-Zdrój', temperature: 3.5, humidity: null, dewPoint: null })
    const healthy = normalizeNeighborStation(await answer(imgw, 50.436, 16.614, () => POLISH_STATIONS))
    expect(healthy).toMatchObject({ stationName: 'Kłodzko', humidity: 90, windSpeed: expect.closeTo(7.2) })
  })

  it('says when the file was downloaded, not when it was asked', async () => {
    const first = await answer(imgw, 50.822, 15.44, () => POLISH_STATIONS)
    vi.setSystemTime(NOW + 10 * 60_000)
    const later = await answer(imgw, 50.822, 15.44, () => POLISH_STATIONS)
    expect(later.fetchedAt).toBe(first.fetchedAt)
    expect(Date.parse(later.fetchedAt)).toBeLessThanOrEqual(NOW)
  })

  it('has nothing to say in the middle of Czechia', async () => {
    const body = await answer(imgw, 49.4, 15.6, () => POLISH_STATIONS)
    expect(body.nearby).toEqual([])
  })
})

describe('station altitude', () => {
  it('does not let the frost on Śnieżka cool down the valley under it', async () => {
    const body = await answer(imgw, 50.694, 15.733, () => POLISH_STATIONS)
    expect(body.station).toMatchObject({ name: 'Śnieżka', altitude: 1603 })

    const model = { temperature: 3, humidity: 80, weatherCode: 3, raw: { elevation: 770 } }
    const values: Record<string, unknown> = { icon_d2: model, ecmwf_ifs: model, gfs: model, imgw: normalizeNeighborStation({ ...body, nearby: body.nearby.slice(0, 1) }) }
    const settled = PROVIDERS.filter((provider) => provider.enabled).map(({ id }) => ({
      status: 'fulfilled',
      value: values[id] ?? { providerStatus: 'not-applicable' },
    }))
    expect(buildResult(settled, NOW).consensus.temperature).toBeCloseTo(3, 1)
  })
})
