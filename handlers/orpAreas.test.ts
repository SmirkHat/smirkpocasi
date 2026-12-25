import { afterEach, describe, expect, it, vi } from 'vitest'
import { orpCodeAt } from './orpAreas'

afterEach(() => vi.restoreAllMocks())

describe('orpCodeAt', () => {
  it.each([
    ['London', 51.51, -0.13],
    ['New York', 40.71, -74.01],
    ['Berlin', 52.52, 13.4],
    ['Wien', 48.21, 16.37],
    // Inside the rectangle around Czechia, but far from every district.
    ['Dresden', 51.05, 13.74],
    ['Wrocław', 51.1, 17.03],
    ['Kłodzko', 50.44, 16.65],
  ])('knows that %s is abroad without measuring the way to every border', (_, lat, lon) => {
    const measured = vi.spyOn(Math, 'hypot')
    expect(orpCodeAt(lat, lon)).toBeNull()
    expect(measured.mock.calls.length).toBeLessThan(200)
  })

  it('still reaches a kilometre beyond the simplified border', () => {
    // Half a kilometre north of the top of Sněžka, outside every outline. The nearest district is Trutnov.
    expect(orpCodeAt(50.745, 15.74)).toBe(5214)
    expect(orpCodeAt(50.76, 15.74)).toBeNull()
  })
})
