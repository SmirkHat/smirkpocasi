import { describe, expect, it } from 'vitest'
import { createRainviewerColorTable } from '../config/rainviewer'
import { NO_DATA, createPalette, decodeLevels, drawPicture, hasSnow } from './radarPixels'

const pixels = (...colors: number[][]) => new Uint8ClampedArray(colors.flat())
const grey = (value: number, alpha = 255) => [value, value, value, alpha]
const rain = (dbz: number) => dbz + 32
const snow = (dbz: number) => 128 + dbz + 32

function painted(palette: Uint32Array, level: number) {
  return [...new Uint8Array(new Uint32Array([palette[level]]).buffer)]
}

describe('LibreWXR raw tiles', () => {
  it('reads rain and snow, also when the canvas nudged the channels', () => {
    const levels = decodeLevels(pixels(grey(52), [51, 53, 52, 255], grey(158), grey(0, 0)), 'raw')
    expect([...levels]).toEqual([rain(20), rain(20), snow(-2), 0])
  })

  it('never turns "no precipitation" next to snow (128) into the strongest storm (127)', () => {
    const palette = createPalette('raw')
    for (const level of decodeLevels(pixels(grey(127), grey(128), grey(129)), 'raw')) expect(painted(palette, level)[3]).toBe(0)
  })

  it('paints light rain in the colour it had before', () => {
    const table = createRainviewerColorTable()
    const palette = createPalette('raw')
    for (const value of [36, 44, 52, 64, 80, 96, 160, 180]) {
      const [level] = decodeLevels(pixels(grey(value)), 'raw')
      expect(painted(palette, level)).toEqual([...table.slice(value * 4, value * 4 + 4)])
    }
  })
})

describe('RainViewer tiles', () => {
  it('reads the published colours exactly', () => {
    const levels = decodeLevels(pixels([136, 221, 238, 255], [0, 163, 224, 255], [255, 238, 0, 255], [206, 192, 135, 150]), 'universalBlue')
    expect([...levels]).toEqual([rain(15), rain(20), rain(35), rain(10)])
  })

  it('reads light snow as snow; its colour is closer to 65 dBZ hail than to weak rain', () => {
    const [level] = decodeLevels(pixels([191, 255, 255, 255]), 'universalBlue')
    expect(level).toBe(snow(10))
    expect(hasSnow(new Uint8Array([0, level]))).toBe(true)
  })

  it('takes the nearest colour when smoothing made a new one', () => {
    expect([...decodeLevels(pixels([2, 160, 222, 255], [255, 167, 193, 255]), 'universalBlue')]).toEqual([rain(20), rain(55)])
  })
})

describe('ČHMÚ images', () => {
  const [ground, aloft, outside, frameLine] = decodeLevels(
    pixels([0, 160, 0, 255], [137, 184, 137, 255], [196, 196, 196, 255], [0, 0, 0, 255]),
    'chmi',
  )

  it('tells rain on the ground, precipitation aloft, no coverage and drawing lines apart', () => {
    expect([ground, aloft, outside, frameLine]).toEqual([rain(20), 128 + rain(20), NO_DATA, 0])
  })

  it('uses the same colour as the other radars, and a fainter one for what does not reach the ground', () => {
    const palette = createPalette('chmi')
    expect(painted(palette, ground)).toEqual(painted(createPalette('raw'), rain(20)))
    expect(painted(palette, aloft).slice(0, 3)).toEqual(painted(palette, ground).slice(0, 3))
    expect(painted(palette, aloft)[3]).toBeLessThan(painted(palette, ground)[3] / 2)
    expect(painted(palette, outside)[3]).toBeGreaterThan(0)
  })
})

describe('drawPicture', () => {
  const picture = { width: 3, height: 2, levels: new Uint8Array([1, 2, 3, 4, 5, 6]) }
  const palette = new Uint32Array(256).map((_, level) => level * 10)
  const drawn = (left: number, top: number) => {
    const target = new Uint32Array(4 * 3)
    drawPicture(target, { width: 4, height: 3 }, picture, palette, left, top)
    return [0, 4, 8].map((row) => [...target.slice(row, row + 4)])
  }

  it('puts the picture where it belongs and cuts off what does not fit', () => {
    expect(drawn(0, 0)).toEqual([[10, 20, 30, 0], [40, 50, 60, 0], [0, 0, 0, 0]])
    expect(drawn(2, 2)).toEqual([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 10, 20]])
    expect(drawn(-1, -1)).toEqual([[50, 60, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])
  })
})
