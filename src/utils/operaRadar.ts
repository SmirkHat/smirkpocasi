import { RADAR_TILE_SIZE } from '../config/radar'
import type { TileBlock } from './radarTiles'
import { NO_DATA } from './radarPixels'

const RAD = Math.PI / 180
const E2 = 0.0066943799901413165
const E = Math.sqrt(E2)
const LAT0 = 55 * RAD
const LON0 = 10 * RAD

function authalicQ(lat: number) {
  const sin = Math.sin(lat)
  return (1 - E2) * (sin / (1 - E2 * sin * sin) + Math.atanh(E * sin) / E)
}

const QP = authalicQ(Math.PI / 2)
const SIN0 = authalicQ(LAT0) / QP
const COS0 = Math.sqrt(1 - SIN0 ** 2)
const RADIUS = 6378.137 * Math.sqrt(QP / 2)
const D = 6378.137 * Math.cos(LAT0) / (Math.sqrt(1 - E2 * Math.sin(LAT0) ** 2) * RADIUS * COS0)

// WGS84 Lambert azimuthal equal-area in km, with ODIM's false easting and northing.
function project(sin: number, cos: number, sinLon: number, cosLon: number) {
  const b = RADIUS * Math.sqrt(2 / (1 + SIN0 * sin + COS0 * cos * cosLon))
  return { x: 1950 + b * D * cos * sinLon, y: 2100 - b / D * (COS0 * sin - SIN0 * cos * cosLon) }
}

export function inOperaGrid(lat: number, lon: number) {
  const sin = authalicQ(lat * RAD) / QP
  const { x, y } = project(sin, Math.sqrt(1 - sin ** 2), Math.sin(lon * RAD - LON0), Math.cos(lon * RAD - LON0))
  return x >= 0 && x < 3800 && y >= 0 && y < 4400
}

const SIDE = 512
const AREA = SIDE * SIDE

/** Reuse the same pixel lookup for the whole loop. Zooming out reads the smaller COG overviews. */
export function operaLookup(block: TileBlock, rect: { left: number; top: number; right: number; bottom: number }) {
  const level = Math.max(0, 7 - block.zoom)
  const scale = 2 ** level
  const world = RADAR_TILE_SIZE * 2 ** block.zoom
  const left = Math.floor(rect.left)
  const top = Math.floor(rect.top)
  const width = Math.ceil(rect.right) - left
  const height = Math.ceil(rect.bottom) - top
  const offsets = new Int32Array(width * height).fill(-1)
  const tiles = new Set<number>()
  const longitudes = Array.from({ length: width }, (_, x) => {
    const lon = ((left + x + 0.5) / world - 0.5) * 2 * Math.PI - LON0
    return { sin: Math.sin(lon), cos: Math.cos(lon) }
  })
  for (let y = 0; y < height; y++) {
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (top + y + 0.5) / world)))
    const sin = authalicQ(lat) / QP
    const cos = Math.sqrt(1 - sin ** 2)
    for (let x = 0; x < width; x++) {
      const lon = longitudes[x]
      const projected = project(sin, cos, lon.sin, lon.cos)
      const col = Math.floor(projected.x / scale)
      const row = Math.floor(projected.y / scale)
      if (col < 0 || col >= 3800 / scale || row < 0 || row >= 4400 / scale) continue
      const tile = Math.floor(row / SIDE) * Math.ceil(3800 / scale / SIDE) + Math.floor(col / SIDE)
      tiles.add(tile)
      offsets[y * width + x] = tile * AREA + (row % SIDE) * SIDE + col % SIDE
    }
  }

  function grid(pictures: Uint8Array[]) {
    const levels = new Uint8Array(offsets.length)
    for (let i = 0; i < offsets.length; i++) {
      const offset = offsets[i]
      levels[i] = pictures[Math.floor(offset / AREA)]?.[offset % AREA] ?? NO_DATA
    }
    return { levels, width, height, left, top, stepX: 1, stepY: 1 }
  }
  return { level, tiles: [...tiles], grid }
}
