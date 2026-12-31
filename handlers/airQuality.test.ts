import { describe, expect, it } from 'vitest'
import { aggregateAqi } from './home'

function station(distanceKm: number, indexValue: number | null, aqi: number | null) {
  return { station: { distanceKm }, indexValue, aqi, pm10: 9.9, pm25: 5.8 }
}

describe('air quality label', () => {
  it('keeps CAMS estimates separate from the observed PM10 value and index', () => {
    const observed = { stations: [station(0.1, 1, 15)] }
    const model = { aqi: 20, pm10: 10 }
    const base = aggregateAqi(observed, model, null)
    const result = aggregateAqi(observed, { ...model, dust: 5.67, wildfirePm10: 0.3 }, null)
    expect(result).toEqual({ ...base, dust: 5.7, wildfirePm10: 0.3 })
    expect(aggregateAqi(null, { dust: -1, wildfirePm10: NaN }, null)).toMatchObject({ dust: null, wildfirePm10: null })
  })

  it('reads ČHMÚ class 1 as the cleanest class, as on 24 December 2026 in Praha', () => {
    const stations = [station(0.6, 1, 15), station(0.8, 1, 15), station(1.1, 1, 15), station(1.6, 0, null), station(2.2, 1, 15)]
    const result = aggregateAqi({ stations }, { aqi: 30 }, null)
    expect(result.indexLevel).toBe('1A')
    expect(result.label).toBe('Velmi dobrá až dobrá')
  })

  it('does not report class 2, still good air, as bad', () => {
    const result = aggregateAqi({ stations: [station(1, 2, 30)] }, { aqi: 30 }, null)
    expect(result.indexLevel).toBe('1B')
    expect(result.label).toBe('Velmi dobrá až dobrá')
  })

  it('keeps bad air bad', () => {
    const result = aggregateAqi({ stations: [station(1, 6, 90), station(2, 5, 75)] }, { aqi: 80 }, null)
    expect(result.label).toBe('Zhoršená až špatná')
  })

  it('leaves out stations that do not measure a pollutant instead of counting them as zero', () => {
    const roadside = { ...station(0.6, 1, 15), pm25: 8.1, o3: null }
    const background = { ...station(0.8, 1, 15), pm25: null, o3: 40 }
    const result = aggregateAqi({ stations: [roadside, background] }, null, null)
    expect(result.pm25).toBe(8.1)
    expect(result.o3).toBe(40)
  })

  it('has no ČHMÚ label when every station reports incomplete data', () => {
    const result = aggregateAqi({ stations: [station(1, 0, null)] }, { aqi: 30 }, null)
    expect(result.label).toBeNull()
    expect(result.aqi).toBe(30)
  })
})
