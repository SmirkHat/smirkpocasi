import { SKY_GRID, type HeroSky } from '../config/heroSky'

/** What was seen over the place, each from 0 to 1. Null is not known, which is not the same as clear. */
export type SeenSky = { cover: number | null; falling: number | null; flashes: boolean | null }

const MIDDLE_KM = 4

export function unpacked(values: string | null) {
  return values === null ? null : Uint8Array.from(atob(values), (character) => character.charCodeAt(0))
}

/** The clouds keep their places and become as dense as the sky over the place is known to be by now. */
export function cloudsLike(clouds: Uint8Array | null, cover: number) {
  const seen = middleOf(clouds)
  if (!clouds || !seen) return clouds
  const gain = Math.min(Math.max(cover / seen, 0.3), 2)
  return Uint8Array.from(clouds, (value) => Math.min(value * gain, 255))
}

/** Mean of the squares around the place itself. */
function middleOf(values: Uint8Array | null) {
  if (!values) return null
  const { columns, rows } = SKY_GRID
  let sum = 0
  for (let row = rows / 2 - MIDDLE_KM; row < rows / 2 + MIDDLE_KM; row += 1) {
    for (let column = columns / 2 - MIDDLE_KM; column < columns / 2 + MIDDLE_KM; column += 1) sum += values[row * columns + column]
  }
  return sum / (2 * MIDDLE_KM) ** 2 / 255
}

export function seenSky(sky: HeroSky | null): SeenSky | null {
  return sky && { cover: middleOf(unpacked(sky.clouds)), falling: middleOf(unpacked(sky.rain)), flashes: sky.flashes }
}
