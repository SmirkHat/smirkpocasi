import { describe, expect, it } from 'vitest'
import { temperatureColor, temperatureStops } from './temperatureColor'

const channels = (color: string) => color.match(/\d+/g)!.map(Number)

function luminance(color: string) {
  const [r, g, b] = channels(color).map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('the colour of a temperature', () => {
  it('stands out from a card at every degree', () => {
    const card = luminance('rgb(34 34 34)')
    for (let celsius = -40; celsius <= 50; celsius += 0.5) {
      expect((luminance(temperatureColor(celsius)) + 0.05) / (card + 0.05), `${celsius}`).toBeGreaterThan(3)
    }
  })

  it('is blue in a frost and red in a heat', () => {
    const [coldRed, , coldBlue] = channels(temperatureColor(-10))
    const [hotRed, , hotBlue] = channels(temperatureColor(36))
    expect(coldBlue).toBeGreaterThan(coldRed)
    expect(hotRed).toBeGreaterThan(hotBlue)
    expect(temperatureColor(-50)).toBe(temperatureColor(-20))
    expect(temperatureColor(60)).toBe(temperatureColor(39))
  })

  it('gives a stretch the colours that lie in it, in either direction', () => {
    expect(temperatureStops(-10, 20).map(({ offset }) => Number(offset.toFixed(2)))).toEqual([0, 0.13, 0.37, 0.53, 0.7, 0.9, 1])
    expect(temperatureStops(20, -10).map(({ color }) => color)).toEqual(temperatureStops(-10, 20).map(({ color }) => color).reverse())
    expect(temperatureStops(5, 5).every(({ offset }) => offset === 0)).toBe(true)
  })
})
