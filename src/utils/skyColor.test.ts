import { describe, expect, it } from 'vitest'
import { skyColors } from './skyColor'

function luminance(color: string) {
  const [r, g, b] = color.match(/\d+/g)!.map((channel) => {
    const value = Number(channel) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (light + 0.05) / (dark + 0.05)
}

describe('the colour of the sky', () => {
  it('carries small text at every temperature, by day and by night', () => {
    for (let celsius = -40; celsius <= 50; celsius += 1) {
      for (const isNight of [true, false]) {
        const { '--sky': sky, '--sky-ink': ink, '--sky-surface': surface, '--primary': accent } = skyColors(celsius, isNight)
        expect(contrast(sky, ink), `${celsius}° ${isNight ? 'night' : 'day'}`).toBeGreaterThan(4.5)
        expect(contrast(surface, ink)).toBeGreaterThan(4.5)
        // Buttons in the accent carry black text.
        expect(contrast(accent, 'rgb(0 0 0)'), `${celsius}°`).toBeGreaterThan(4.5)
      }
    }
  })

  it('is dark at night and bright by day', () => {
    for (const celsius of [-15, 0, 8, 20, 35]) {
      expect(luminance(skyColors(celsius, true)['--sky'])).toBeLessThan(0.1)
      expect(luminance(skyColors(celsius, false)['--sky'])).toBeGreaterThan(0.17)
    }
  })

  it('does not change within the degree that is shown', () => {
    expect(skyColors(6.6, false)).toEqual(skyColors(7.4, false))
    expect(skyColors(7.6, false)).not.toEqual(skyColors(7.4, false))
  })
})
