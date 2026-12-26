import { describe, expect, it } from 'vitest'
import {
  HERO_TILE_SIZE,
  HERO_ZOOM_CZ,
  HERO_ZOOM_WORLD,
  computeHeroTiles,
  isInCzechBounds,
  projectToTile,
} from './heroTiles'

describe('heroTiles', () => {
  it('picks ČÚZK orthophoto inside Czech bounds with Sentinel-2 fallback, and Sentinel-2 abroad', () => {
    expect(isInCzechBounds(49.231, 13.516)).toBe(true)
    expect(isInCzechBounds(38.722, -9.139)).toBe(false)

    const susice = computeHeroTiles(49.231, 13.516, 1280, 320)!
    expect(susice.isCzech).toBe(true)
    expect(susice.zoom).toBe(HERO_ZOOM_CZ)
    expect(susice.tiles[0].url).toContain('ags.cuzk.gov.cz')
    expect(susice.tiles[0].fallbackUrl).toContain('tiles.maps.eox.at')

    const lisbon = computeHeroTiles(38.722, -9.139, 1280, 320)!
    expect(lisbon.isCzech).toBe(false)
    expect(lisbon.zoom).toBe(HERO_ZOOM_WORLD)
    expect(lisbon.tiles[0].url).toContain('s2cloudless-2025')
    expect(lisbon.tiles[0].fallbackUrl).toBeUndefined()
  })

  it('covers the full viewport box with no gaps around the projected center', () => {
    const grid = computeHeroTiles(50.0755, 14.4378, 390, 310)!
    const minLeft = Math.min(...grid.tiles.map((t) => t.left))
    const maxRight = Math.max(...grid.tiles.map((t) => t.left + HERO_TILE_SIZE))
    const minTop = Math.min(...grid.tiles.map((t) => t.top))
    const maxBottom = Math.max(...grid.tiles.map((t) => t.top + HERO_TILE_SIZE))
    expect(minLeft).toBeLessThanOrEqual(0)
    expect(maxRight).toBeGreaterThanOrEqual(390)
    expect(minTop).toBeLessThanOrEqual(0)
    expect(maxBottom).toBeGreaterThanOrEqual(310)
  })

  it('projects tile coordinates consistently with standard Web Mercator', () => {
    const { x, y } = projectToTile(0, 0, 2)
    expect(x).toBeCloseTo(2, 6)
    expect(y).toBeCloseTo(2, 6)
  })

  it('rejects invalid coordinates or empty dimensions', () => {
    expect(computeHeroTiles(NaN, 14, 1000, 300)).toBeNull()
    expect(computeHeroTiles(50, 14, 0, 300)).toBeNull()
  })
})
