import { describe, expect, it } from 'vitest'
import { createRainviewerColorTable } from '../config/rainviewer'
import { NO_DATA, createPalette, decodeLevels, hasSnow, placePicture } from './radarPixels'

const pixels = (...colors: number[][]) => new Uint8ClampedArray(colors.flat())
const grey = (value: number, alpha = 255) => [value, value, value, alpha]
const rain = (dbz: number) => dbz + 32
const snow = (dbz: number) => 128 + dbz + 32

function painted(palette: Uint8Array, level: number) {
  return [...palette.slice(level * 4, level * 4 + 4)]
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

  it('distinguishes precipitation aloft by colour alone, with the same opacity across all sources', () => {
    const palette = createPalette('chmi')
    const world = createPalette('raw')
    const backup = createPalette('universalBlue')
    for (let dbz = 4; dbz <= 60; dbz++) {
      const expected = painted(world, rain(dbz))
      expect(painted(palette, rain(dbz))).toEqual(expected)
      expect(painted(backup, rain(dbz))).toEqual(expected)
      expect(painted(palette, 128 + rain(dbz))[3]).toBe(expected[3])
    }
    expect(painted(palette, aloft).slice(0, 3)).not.toEqual(painted(palette, ground).slice(0, 3))
    expect(painted(palette, outside)[3]).toBeGreaterThan(0)
  })
})

describe('placePicture', () => {
  const picture = { width: 3, height: 2, levels: new Uint8Array([1, 2, 3, 4, 5, 6]) }
  const drawn = (left: number, top: number) => {
    const target = new Uint8Array(4 * 3)
    placePicture(target, { width: 4, height: 3 }, picture, left, top)
    return [0, 4, 8].map((row) => [...target.slice(row, row + 4)])
  }

  it('puts the picture where it belongs and cuts off what does not fit', () => {
    expect(drawn(0, 0)).toEqual([[1, 2, 3, 0], [4, 5, 6, 0], [0, 0, 0, 0]])
    expect(drawn(2, 2)).toEqual([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 1, 2]])
    expect(drawn(-1, -1)).toEqual([[5, 6, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])
  })
})
