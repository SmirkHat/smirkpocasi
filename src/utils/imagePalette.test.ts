import { describe, expect, it } from 'vitest'
import { uiThemeFromDominant } from './imagePalette'

const CARD = '#222222'

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (lighter + 0.05) / (darker + 0.05)
}

/** A coarse walk through every colour a place photo can be dominated by. */
const photoColors = [0, 51, 102, 153, 204, 255].flatMap((r, _, steps) => steps.flatMap((g) => steps.map((b) => [r, g, b])))

describe('uiThemeFromDominant', () => {
  const themes = photoColors.map((rgb) => uiThemeFromDominant(rgb)!)

  it('keeps button text readable on the accent for any photo', () => {
    expect(Math.min(...themes.map((theme) => contrast(theme['--primary'], theme['--primary-foreground'])))).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps accent lines and icons visible on cards for any photo', () => {
    for (const key of ['--primary', '--chart-2'] as const) {
      expect(Math.min(...themes.map((theme) => contrast(theme[key], CARD)))).toBeGreaterThanOrEqual(2.99)
    }
  })
})
