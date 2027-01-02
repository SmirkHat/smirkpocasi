import { expect, it } from 'vitest'
import { cloudCover } from './cloudMap'

const CLOUD = [255, 255, 255, 255]
const LAND = [0, 192, 0, 255]
const pixels = (...values: number[][]) => new Uint8ClampedArray(values.flat())
const grey = (...values: number[]) => pixels(...values.map((value) => [value, value, value, 255]))

it('takes the place of clouds from the mask and their density from the infrared picture', () => {
  const [ground, low, high, cold] = cloudCover(pixels(LAND, CLOUD, CLOUD, LAND), grey(80, 80, 140, 84))
  expect(ground).toBe(0)
  // Low cloud is as warm as the ground and still is a cloud.
  expect(low).toBeGreaterThan(80)
  expect(high).toBe(255)
  expect(cold).toBeLessThan(low)
})
