import { describe, expect, it } from 'vitest'
import {
  HERO_TILE_SIZE,
  HERO_ZOOM_CZ,
  HERO_ZOOM_WORLD,
  computeHeroTiles,
  heroZoomFor,
  isInCzechBounds,
  projectToTile,
} from './heroTiles'

describe('heroTiles', () => {
  it('picks ČÚZK orthophoto inside Czech bounds with Sentinel-2 fallback, and Sentinel-2 abroad', () => {
    expect(isInCzechBounds(49.231, 13.516)).toBe(true)
    expect(isInCzechBounds(38.722, -9.139)).toBe(false)

    const susice = computeHeroTiles(49.231, 13.516, 1280, 320)!
    expect(susice.isCzech).toBe(true)
    expect(susice.zoom).toBe(15)
    expect(susice.tiles[0].url).toContain('ags.cuzk.gov.cz')
    expect(susice.tiles[0].fallbackUrl).toContain('tiles.maps.eox.at')

    const lisbon = computeHeroTiles(38.722, -9.139, 1280, 320)!
    expect(lisbon.isCzech).toBe(false)
    expect(lisbon.zoom).toBe(HERO_ZOOM_WORLD)
    expect(lisbon.tiles[0].url).toContain('s2cloudless-2025')
    expect(lisbon.tiles[0].fallbackUrl).toBeUndefined()
  })

  it('zooms tighter for small villages and keeps wide framing for large cities', () => {
    expect(heroZoomFor(true, 1_300_000)).toBe(HERO_ZOOM_CZ)
    expect(heroZoomFor(true, 100_000)).toBe(14)
    expect(heroZoomFor(true, 11_000)).toBe(15)
    expect(heroZoomFor(true, 150)).toBe(16)
    expect(heroZoomFor(true, null)).toBe(15)
    expect(heroZoomFor(false, 500_000)).toBe(HERO_ZOOM_WORLD)
    expect(heroZoomFor(false, 2_000)).toBe(14)
    expect(computeHeroTiles(49.10513, 13.37794, 1280, 320, 150)?.zoom).toBe(16)
  })

  it.each([
    [50.0755, 14.4378, 390, 310],
    [49.231, 13.516, 1680, 1125],
    [49.231, 13.516, 390, 2300],
    [50, 14, 5120, 1125],
    [0, 179.999, 3840, 1152],
    [90, -179.999, 1000, 1100],
    [-90, 0, 800, 900],
    [0, 0, 2560, 768],
    [0, 0, 2560.5, 768.5],
  ])('covers %s, %s at %s × %s without gaps or unbounded requests', (lat, lon, width, height) => {
    const { tiles, tileSize, zoom } = computeHeroTiles(lat, lon, width, height)!
    const columns = [...new Set(tiles.map((tile) => tile.left))]
    const rows = [...new Set(tiles.map((tile) => tile.top))]
    expect(columns.length).toBeLessThanOrEqual(11)
    expect(rows.length).toBeLessThanOrEqual(4)
    expect(tiles.length).toBe(columns.length * rows.length)
    expect(new Set(tiles.map((tile) => tile.key)).size).toBe(tiles.length)
    expect(tiles.every(({ x, y }) => x >= 0 && x < 2 ** zoom && y >= 0 && y < 2 ** zoom)).toBe(true)
    for (const [edges, length] of [[columns, width], [rows, height]] as const) {
      expect(edges[0]).toBeLessThanOrEqual(0)
      expect(edges.at(-1)! + tileSize).toBeGreaterThanOrEqual(length)
      expect(edges.every((offset, i) => offset === edges[0] + i * tileSize)).toBe(true)
    }
  })

  it('keeps the town at the centre, including when the tiles need to scale up', () => {
    for (const height of [359, 1125]) {
      const { tiles, tileSize, zoom } = computeHeroTiles(49.231, 13.516, 1680, height)!
      const { x, y } = projectToTile(49.231, 13.516, zoom)
      const first = tiles[0]
      expect(Math.abs(first.left + (x - first.x) * tileSize - 840)).toBeLessThanOrEqual(0.5)
      expect(Math.abs(first.top + (y - first.y) * tileSize - height / 2)).toBeLessThanOrEqual(0.5)
      if (height === 359) expect(tileSize).toBe(HERO_TILE_SIZE)
      else expect(tileSize).toBeGreaterThan(HERO_TILE_SIZE)
    }
  })

  it('projects tile coordinates consistently with standard Web Mercator', () => {
    const { x, y } = projectToTile(0, 0, 2)
    expect(x).toBeCloseTo(2, 6)
    expect(y).toBeCloseTo(2, 6)
  })

  it('rejects invalid coordinates or empty dimensions', () => {
    expect(computeHeroTiles(NaN, 14, 1000, 300)).toBeNull()
    expect(computeHeroTiles(50, 14, 0, 300)).toBeNull()
    expect(computeHeroTiles(50, 14, Infinity, 300)).toBeNull()
  })
})
