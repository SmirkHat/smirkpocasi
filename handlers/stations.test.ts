import { afterEach, describe, expect, it, vi } from 'vitest'
import { normalizeInpocasiStation } from '../src/api/normalizers/inpocasi'
import { normalizeNeighborStation } from '../src/api/normalizers/neighborStation'
import { PROVIDERS } from '../src/config/providers'
import { buildCurrentRain, buildResult, publicSource } from '../src/utils/consensusCore'
import geosphere from './geosphere'
import imgw from './imgw'
import inpocasi from './inpocasi-stations'

const NOW = Date.parse('2026-12-24T21:50:00Z')
/** One answer for all tests, because the handler keeps it in memory. */
const POLISH_STATIONS = [
  { id_stacji: '12520', data_pomiaru: '2026-12-24', godzina_pomiaru: '21', temperatura: '5.3', suma_opadu: '0.8' },
  { id_stacji: '12510', data_pomiaru: '2026-12-24', godzina_pomiaru: '21', temperatura: '-1.5' },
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

afterEach(() => vi.unstubAllGlobals())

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

  it('does not take the Polish total of the past hours for rain falling now', async () => {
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

describe('station altitude', () => {
  it('does not let the frost on Śnieżka cool down the valley under it', async () => {
    const body = await answer(imgw, 50.694, 15.733, () => POLISH_STATIONS)
    expect(body.station).toMatchObject({ name: 'Śnieżka', altitude: 1613 })

    const model = { temperature: 3, humidity: 80, weatherCode: 3, raw: { elevation: 770 } }
    const values: Record<string, unknown> = { icon_d2: model, ecmwf_ifs: model, gfs: model, imgw: normalizeNeighborStation(body) }
    const settled = PROVIDERS.filter((provider) => provider.enabled).map(({ id }) => ({
      status: 'fulfilled',
      value: values[id] ?? { providerStatus: 'not-applicable' },
    }))
    expect(buildResult(settled, NOW).consensus.temperature).toBeCloseTo(3, 1)
  })
})
