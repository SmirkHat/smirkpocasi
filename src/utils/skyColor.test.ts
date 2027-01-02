import { describe, expect, it } from 'vitest'
import { heroEffects } from './heroEffects'
import { skyColors as colorsIn } from './skyColor'

const skyColors = (celsius: number, isNight: boolean) => colorsIn(celsius, heroEffects({ code: 0, minutes: isNight ? 0 : 720, sunrise: 480, sunset: 960 }))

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

  it('is darker at night than by day', () => {
    for (const celsius of [-15, 0, 8, 20, 35]) {
      expect(luminance(skyColors(celsius, true)['--sky'])).toBeLessThan(0.1)
      expect(luminance(skyColors(celsius, false)['--sky'])).toBeGreaterThan(1.4 * luminance(skyColors(celsius, true)['--sky']))
    }
  })

  it('does not change within the degree that is shown', () => {
    expect(skyColors(6.6, false)).toEqual(skyColors(7.4, false))
    expect(skyColors(7.6, false)).not.toEqual(skyColors(7.4, false))
  })
})
