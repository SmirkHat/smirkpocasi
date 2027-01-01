import { afterEach, describe, expect, it, vi } from 'vitest'
import { pickRoadWeather, sjtskToWgs84, splitRoadLines } from './roadWeather'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('road weather coordinates and parsing', () => {
  it('converts S-JTSK district coordinates to Czech lat/lon accurately', () => {
    const pisek = sjtskToWgs84(-774888, -1118066)
    expect(pisek.lat).toBeCloseTo(49.38, 1)
    expect(pisek.lon).toBeCloseTo(14.13, 1)

    const ostrava = sjtskToWgs84(-456247, -1112679)
    expect(ostrava.lat).toBeCloseTo(49.75, 1)
    expect(ostrava.lon).toBeCloseTo(18.5, 1)
  })

  it('splits <br/> descriptions into plain text without markup', () => {
    expect(splitRoadLines('Silnice I. třídy: holé vlhké<br/><b>Silnice II. třídy</b>: mlhavo')).toEqual([
      'Silnice I. třídy: holé vlhké',
      'Silnice II. třídy : mlhavo',
    ])
  })

  it('picks the nearest fresh district and ignores stale or far ones', () => {
    const now = Date.parse('2027-01-01T08:00:00Z')
    const base = {
      passability: ['holé vlhké'],
      annotation: null,
      weather: 'mlhavo',
      temperature: '0 až 2 °C',
    }
    const areas = [
      { ...base, id: 1, areaName: 'Praha', lat: 50.08, lon: 14.44, changedAt: now - 30 * 60_000 },
      { ...base, id: 2, areaName: 'Stará oblast', lat: 50.08, lon: 14.44, changedAt: now - 7 * 3_600_000 },
    ]
    expect(pickRoadWeather(areas, 50.09, 14.45, now)).toMatchObject({ areaName: 'Praha', weather: 'mlhavo' })
    expect(pickRoadWeather([areas[1]], 50.09, 14.45, now)).toBeNull()
    expect(pickRoadWeather(areas, 48.2, 16.4, now)).toBeNull()
  })

  it('returns null outside Czechia without fetching', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { roadWeatherAt } = await import('./roadWeather')
    expect(await roadWeatherAt(47.27, 11.4)).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
