import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { getWeatherInfo, isCalmWeather } from './weatherCodes'

const CODES = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]
const SUN = '#ffe14d'
const MOON = '#f7dc93'
const draw = (code: number | null, night = false) => renderToStaticMarkup(createElement(getWeatherInfo(code, { night }).Icon))

describe('weather icons', () => {
  it('have a picture for every code and one of their own for an unknown one', () => {
    for (const code of CODES) expect(draw(code), `${code}`).not.toBe(draw(null))
    expect(draw(null)).toMatch(/^<svg/)
  })

  it('swap the sun for the moon at night and leave the rest alone', () => {
    for (const code of CODES) {
      const [day, night] = [draw(code), draw(code, true)]
      expect(day).not.toContain(MOON)
      expect(night, `${code}`).not.toContain(SUN)
      if (day.includes(SUN)) expect(night, `${code}`).toContain(MOON)
      else expect(night, `${code}`).toBe(day)
    }
  })

  it('look different for weather that is easy to mix up', () => {
    // Clear and mostly clear, cloudy night and overcast, drizzle, rain and snow, and the three strengths of rain.
    for (const pair of [[0, 1], [2, 3], [51, 61], [61, 71], [61, 63], [63, 65], [63, 95], [95, 96], [3, 45]]) {
      for (const night of [false, true]) expect(draw(pair[0], night), pair.join()).not.toBe(draw(pair[1], night))
    }
  })
})

describe('the smirk', () => {
  const FACE = 'href="/logo.svg#smirk"'
  const face = (code: number) => renderToStaticMarkup(createElement(getWeatherInfo(code).Icon, { face: true }))

  it('appears only when asked for', () => {
    expect(face(3)).toContain(FACE)
    for (const code of CODES) expect(draw(code), `${code}`).not.toContain(FACE)
  })

  it('uses the logo artwork in the forecast, with a serious expression in dangerous weather', () => {
    for (const code of CODES) {
      for (const night of [true, false]) {
        const { Icon } = getWeatherInfo(code, { night })
        const html = renderToStaticMarkup(createElement(Icon, { face: isCalmWeather(code) || 'serious' }))
        expect(html).toContain('stroke="#292f33"')
        expect(html.includes(FACE)).toBe(isCalmWeather(code))
        expect(html.includes('href="/logo.svg#smirk-eyes"')).toBe(!isCalmWeather(code))
      }
    }
  })

  it('has no place in ice, downpours, heavy snow, storms or weather nobody knows', () => {
    expect(CODES.filter((code) => !isCalmWeather(code))).toEqual([48, 56, 57, 65, 66, 67, 75, 82, 86, 95, 96, 99])
    for (const code of [null, undefined, 42]) expect(isCalmWeather(code)).toBe(false)
  })
})
