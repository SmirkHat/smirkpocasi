import { expect, it } from 'vitest'
import { SKY_GRID } from '../config/heroSky'
import { cloudsLike, seenSky, unpacked } from './heroSky'

const { columns, rows } = SKY_GRID
const grid = (value: (column: number, row: number) => number) =>
  Buffer.from(Uint8Array.from({ length: columns * rows }, (_, index) => value(index % columns, Math.floor(index / columns)))).toString('base64')

it('reads the sky right over the place, not the clouds on the horizon', () => {
  const edge = grid((column) => (column < 10 ? 255 : 0))
  expect(seenSky({ clouds: edge, rain: grid(() => 255), flashes: false, radar: 'ČHMÚ' })).toEqual({ cover: 0, falling: 1, flashes: false })
  expect(unpacked(edge)).toHaveLength(columns * rows)
})

it('thins old clouds out when the sky has cleared, and leaves gaps where they are', () => {
  const clouds = unpacked(grid((column) => (column < 60 ? 200 : 0)))
  const thinned = cloudsLike(clouds, 0.4)!
  expect(thinned[0]).toBeLessThan(130)
  expect(thinned[95]).toBe(0)
  expect(cloudsLike(null, 0.4)).toBeNull()
})

it('tells an unknown sky from a clear one', () => {
  expect(seenSky({ clouds: null, rain: null, flashes: null, radar: null })).toEqual({ cover: null, falling: null, flashes: null })
  expect(seenSky(null)).toBeNull()
})
