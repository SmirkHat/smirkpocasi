import { describe, expect, it } from 'vitest'
import STATIONS from '../../data/climate-normals.json'
import { maximaFromStations, normalMaximaAt } from './climateNormals'

const JANUARY = 0
const JULY = 6

describe('normal daily maxima', () => {
  it('rebuilds every station from the others', () => {
    const errors = STATIONS.flatMap((station) =>
      maximaFromStations(STATIONS.filter((other) => other !== station), station).map((value, month) => Math.abs(value - station.maxima[month])),
    ).sort((a, b) => a - b)

    expect(errors).toHaveLength(160 * 12)
    expect(errors.reduce((sum, error) => sum + error, 0) / errors.length).toBeLessThan(0.3)
    // The sentence needs a difference of 3 °C, so it must not come from an error of the normal.
    expect(errors.filter((error) => error >= 2).length / errors.length).toBeLessThan(0.005)
  })

  it('counts with the height of the place', () => {
    const [valley, summit] = [700, 1600].map((elevation) => normalMaximaAt(50.736, 15.74, elevation)!)
    expect(valley[JULY] - summit[JULY]).toBeGreaterThan(5)
    expect(summit[JANUARY]).toBeLessThan(-2)
  })

  it('says nothing abroad or without a height', () => {
    expect(normalMaximaAt(48.2, 16.37, 170)).toBeNull()
    expect(normalMaximaAt(50.075, 14.438, undefined)).toBeNull()
  })
})
