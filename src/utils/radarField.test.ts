import { describe, expect, it } from 'vitest'
import { paintField, smoothField, type RadarField, type RadarGrid } from './radarField'
import { NO_DATA, createPalette } from './radarPixels'

const SIZE = 40
const rain = (dbz: number) => dbz + 32
const snow = (dbz: number) => 128 + dbz + 32

/** Rain where `level` says so, on a square of 40 x 40 source pixels, each `step` pixels of the world wide. */
function grid(level: (x: number, y: number) => number, step = 1): RadarGrid {
  const levels = Uint8Array.from({ length: SIZE * SIZE }, (_, index) => level(index % SIZE, Math.floor(index / SIZE)))
  return { levels, width: SIZE, height: SIZE, left: 0, top: 0, stepX: step, stepY: step }
}
const wholeOf = (step = 1, columns = SIZE) => ({ left: 0, top: 0, width: SIZE * step, height: SIZE * step, columns, rows: columns })

function painted(field: RadarField, palette = createPalette('raw'), before: RadarField | null = null, share = 1) {
  const pixels = new Uint8ClampedArray(field.columns * field.rows * 4)
  paintField(pixels, palette, field, before, share)
  return (x: number, y: number) => [...pixels.slice((y * field.columns + x) * 4, (y * field.columns + x) * 4 + 4)]
}
const colourOf = (level: number, encoding: 'raw' | 'chmi' = 'raw') => [...createPalette(encoding).slice(level * 4, level * 4 + 4)]

describe('the smooth radar', () => {
  it('keeps the colour of steady rain and leaves dry land clear', () => {
    const at = painted(smoothField(grid((x) => (x < 20 ? rain(30) : 0)), wholeOf(), 1.4))
    expect(at(8, 20)).toEqual(colourOf(rain(30)))
    expect(at(32, 20)[3]).toBe(0)
  })

  it('fades at the edge of a storm without inventing lighter rain around it', () => {
    const at = painted(smoothField(grid((x) => (x < 20 ? rain(48) : 0)), wholeOf(), 1.4))
    const edge = [18, 19, 20, 21, 22, 23].map((x) => at(x, 20))
    const opacities = edge.map(([, , , alpha]) => alpha)
    expect(opacities).toEqual([...opacities].sort((a, b) => b - a))
    expect(opacities.some((alpha) => alpha > 20 && alpha < 230)).toBe(true)
    for (const [red, green, blue, alpha] of edge) if (alpha) expect([red, green, blue]).toEqual(colourOf(rain(48)).slice(0, 3))
  })

  it('makes no hail of the border between rain and snow', () => {
    const at = painted(smoothField(grid((x) => (x < 20 ? rain(10) : snow(10))), wholeOf(), 1.4))
    const [wet, white] = [colourOf(rain(10)), colourOf(snow(10))]
    for (let x = 16; x < 24; x += 1) {
      at(x, 20).forEach((value, channel) => {
        expect(value).toBeGreaterThanOrEqual(Math.min(wet[channel], white[channel]) - 1)
        expect(value).toBeLessThanOrEqual(Math.max(wet[channel], white[channel]) + 1)
      })
    }
  })

  it('is equally smooth whatever the size of the pixels a source sends', () => {
    // The same storm, 40 pixels of the world wide, once in pixels of 1 and once of 2.
    const fine = painted(smoothField(grid((x, y) => (x < 20 && y < 40 ? rain(40) : 0)), { ...wholeOf(), width: 40, height: 40 }, 3))
    const coarse = painted(smoothField(grid((x) => (x < 10 ? rain(40) : 0), 2), { ...wholeOf(), width: 40, height: 40 }, 3))
    for (let x = 12; x < 28; x += 1) expect(Math.abs(fine(x, 20)[3] - coarse(x, 20)[3])).toBeLessThan(16)
  })

  it('shows a lone shower and drops the noise that only RainViewer sends', () => {
    const at = painted(smoothField(grid((x, y) => (x > 9 && x < 13 && y > 9 && y < 13 ? rain(15) : x > 25 ? rain(-2) : 0)), wholeOf(), 1.4))
    expect(at(11, 11)[3]).toBeGreaterThan(120)
    expect(at(32, 20)[3]).toBe(0)
  })

  it('keeps precipitation aloft distinct and what lies out of range grey', () => {
    const palette = createPalette('chmi')
    const at = painted(smoothField(grid((x) => (x < 20 ? snow(20) : NO_DATA)), wholeOf(), 1.4), palette)
    expect(at(5, 20)).toEqual(colourOf(snow(20), 'chmi'))
    expect(at(35, 20)).toEqual(colourOf(NO_DATA, 'chmi'))
  })

  it('keeps opacity across the boundary between equal returns aloft and on the ground', () => {
    const at = painted(smoothField(grid((x) => (x < 20 ? snow(20) : rain(20))), wholeOf(), 1.4), createPalette('chmi'))
    for (let x = 0; x < SIZE; x++) expect(at(x, 20)[3]).toBe(colourOf(rain(20))[3])
  })

  it('goes from one frame to the next through what lies between', () => {
    const before = smoothField(grid(() => rain(20)), wholeOf(), 1.4)
    const after = smoothField(grid(() => rain(40)), wholeOf(), 1.4)
    const palette = createPalette('raw')
    expect(painted(after, palette, before, 0)(20, 20)).toEqual(colourOf(rain(20)))
    expect(painted(after, palette, before, 0.5)(20, 20)).toEqual(colourOf(rain(30)))
    expect(painted(after, palette, before, 1)(20, 20)).toEqual(colourOf(rain(40)))
  })

  it('reuses the memory of an older frame without a trace of it', () => {
    const old = smoothField(grid(() => rain(50)), wholeOf(), 1.4)
    const fresh = smoothField(grid(() => 0), wholeOf(), 1.4, old.values)
    expect(fresh.values).toBe(old.values)
    expect(fresh.values.some((value) => value)).toBe(false)
  })
})
