import { afterEach, expect, it, vi } from 'vitest'
import { weatherDetails } from './weatherDetails'
import { soilAt } from '../src/server/soil'
import { temperatureSpread } from '../src/server/temperatureSpread'
import { imgwNowcast } from '../src/server/imgwNowcast'

vi.mock('../src/server/soil', () => ({ soilAt: vi.fn() }))
vi.mock('../src/server/temperatureSpread', () => ({ temperatureSpread: vi.fn() }))
vi.mock('../src/server/imgwNowcast', () => ({ imgwNowcast: vi.fn() }))
vi.mock('../src/server/upperAir', () => ({ upperAir: async () => null }))
vi.mock('../src/server/foreignAvalanche', () => ({ foreignAvalanche: async () => null }))
vi.mock('../src/server/roadWeather', () => ({ roadWeatherAt: async () => null }))
vi.mock('../src/server/imsSnow', () => ({ imsSnowAt: async () => null }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

it('preserves the exact cadastral point, keeps partial results and skips IMGW by default', async () => {
  vi.stubEnv('IMGW_NOWCAST_ENABLED', undefined)
  const soil = { name: 'Moravská Ostrava', ku: 713520, date: '2026-12-30', unit: '% VVK', value: 89 } as const
  vi.mocked(soilAt).mockResolvedValue(soil)
  vi.mocked(temperatureSpread).mockRejectedValue(new Error('offline'))
  const details = await weatherDetails(49.82107, 18.26972)
  expect(soilAt).toHaveBeenCalledWith(49.82107, 18.26972)
  expect(details).toEqual({ soil, profiles: null, spread: [], rain: null, avalanche: null, road: null, snowCover: null })
  expect(imgwNowcast).not.toHaveBeenCalled()
})

it('continues without a failed optional source when IMGW is enabled', async () => {
  vi.stubEnv('IMGW_NOWCAST_ENABLED', '1')
  vi.mocked(soilAt).mockRejectedValue(new Error('timeout'))
  vi.mocked(imgwNowcast).mockRejectedValue(new Error('offline'))
  vi.mocked(temperatureSpread).mockResolvedValue([])
  expect(await weatherDetails(49.82, 18.26)).toMatchObject({ rain: null, soil: null })
  expect(imgwNowcast).toHaveBeenCalledWith({ lat: 49.82, lon: 18.26 })
})
