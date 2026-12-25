import { describe, expect, it } from 'vitest'
import { nightTemperatureColor, temperatureColor } from './temperatureColor'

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

  it('stays visible on the page at night, and darker than by day', () => {
    const page = luminance('rgb(23 23 23)')
    for (let celsius = -40; celsius <= 50; celsius += 0.5) {
      const night = luminance(nightTemperatureColor(celsius))
      expect((night + 0.05) / (page + 0.05), `${celsius}`).toBeGreaterThan(1.6)
      expect(night).toBeLessThan(luminance(temperatureColor(celsius)))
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
})
