import { expect, it } from 'vitest'
import { compareBands, readAifs, readClaef } from './temperatureSpread'

const place = { lat: 49.82, lon: 18.26 }
const now = Date.parse('2026-12-31T12:00Z')
const hour = 3600_000
const time = now + 6 * hour

function aifs(n: number) {
  const members = Array.from({ length: n }, (_, i) => [
    i ? 'temperature_2m_member' + String(i).padStart(2, '0') : 'temperature_2m', [i - 20],
  ])
  return {
    latitude: place.lat, longitude: place.lon,
    hourly_units: { time: 'unixtime', temperature_2m: '°C' },
    hourly: { time: [time / 1000], ...Object.fromEntries(members) },
  }
}

function claef() {
  const field = (value: number) => ({ data: [value], unit: 'degree Celsius' })
  return {
    reference_time: new Date(now).toISOString(),
    timestamps: [new Date(time).toISOString()],
    features: [{
      geometry: { coordinates: [place.lon, place.lat] },
      properties: { parameters: { '2t_p10': field(-4), '2t_p50': field(3), '2t_p90': field(7) } },
    }],
  }
}

it('compares AIFS with C-LAEF only at identical forecast hours, across the day boundary', () => {
  const global = readAifs(aifs(51), place)
  const local = readClaef(claef(), place, now)
  expect(global).toEqual([{ time, low: -15, median: 5, high: 25 }])
  expect(local).toEqual([{ time, low: -4, median: 3, high: 7 }])
  const tomorrow = { ...global[0], time: now + 24 * hour }
  expect(compareBands([...global, tomorrow], local, now + 12345)).toEqual([
    { time, aifs: global[0], claef: local[0] },
    { time: tomorrow.time, aifs: tomorrow, claef: undefined },
  ])
})

it('rejects a partial ensemble, malformed units and a grid too far away', () => {
  expect(readAifs(aifs(44), place)).toEqual([])
  expect(readAifs({ ...aifs(51), latitude: null }, place)).toEqual([])
  const wrong = aifs(51)
  wrong.hourly_units.temperature_2m = '°F'
  expect(readAifs(wrong, place)).toEqual([])
  expect(readClaef(claef(), { ...place, lon: 14 }, now)).toEqual([])
  expect(readClaef(claef(), place, now + 18 * hour)).toEqual([])
  const invalid = claef()
  invalid.features[0].properties.parameters['2t_p90'].data = [1]
  expect(readClaef(invalid, place, now)).toEqual([])
})

it('interpolates percentiles for an even member count and never substitutes missing data with zero', () => {
  expect(readAifs(aifs(50), place)[0]).toMatchObject({ low: -15.1, median: 4.5, high: 24.1 })
  expect(compareBands([], [], now)).toEqual([])
})
