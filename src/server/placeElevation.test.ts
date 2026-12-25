import { beforeEach, expect, it, vi } from 'vitest'

const list = vi.hoisted(() => vi.fn())
vi.mock('../../handlers/chmi', () => ({ chmiStations: { atHand: list } }))

const TOWN = { lat: 50.7, lon: 15.6 }
/** 0.01° are 1.1 km. */
const station = (lat: number, elevation: number | null) => ({ lat, lon: 15.6, elevation }) as { lat: number; lon: number; elevation: number }

beforeEach(() => {
  vi.resetModules()
  list.mockReset()
})

it('takes the altitude from the closest stations, the lower ones first', async () => {
  const { elevationFromStations } = await import('./placeElevation')
  const estimate = elevationFromStations([station(50.71, 300), station(50.69, 320), station(50.72, 420)], TOWN)!
  expect(estimate).toBeGreaterThan(300)
  expect(estimate).toBeLessThan(320)
})

it('puts a town between summits into the valley', async () => {
  const { elevationFromStations } = await import('./placeElevation')
  const around = [station(50.75, 1400), station(50.65, 1300), station(50.76, 780), station(50.64, 760), station(50.77, 1100)]
  expect(elevationFromStations(around, TOWN)).toBeLessThan(850)
  // A station of its own knows better.
  expect(elevationFromStations([...around, station(50.701, 1020)], TOWN)).toBeGreaterThan(950)
})

it('knows nothing without a list of stations or far from all of them, and skips those without an altitude', async () => {
  const { elevationAtHand } = await import('./placeElevation')
  list.mockReturnValue(null)
  expect(elevationAtHand(TOWN)).toBeNull()
  list.mockReturnValue({ stations: [station(50.9, 500)] })
  expect(elevationAtHand(TOWN)).toBeNull()
  list.mockReturnValue({ stations: [station(50.7, null), station(50.7, 740)] })
  expect(elevationAtHand(TOWN)).toBe(740)
})

it('uses what Open-Meteo said about the same place instead of an estimate', async () => {
  const { elevationAtHand, rememberElevation } = await import('./placeElevation')
  list.mockReturnValue({ stations: [station(50.7, 740)] })
  rememberElevation(TOWN, undefined)
  expect(elevationAtHand(TOWN)).toBe(740)
  rememberElevation(TOWN, 738)
  expect(elevationAtHand({ lat: 50.7012, lon: 15.6011 })).toBe(738)
  expect(elevationAtHand({ lat: 50.72, lon: 15.6 })).toBe(740)
})
