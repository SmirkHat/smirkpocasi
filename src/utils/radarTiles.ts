import { RADAR_MAX_NATIVE_ZOOM, RADAR_TILE_SIZE as TILE_SIZE } from '../config/radar'
import { isForecast, type RadarFrame } from './radarFrames'
import type { PictureRequest } from './radarPictures'

export type Origin = { lat: number; lon: number }
export type Piece = PictureRequest & { left: number; top: number }

export function tileRequest(frame: RadarFrame, z: number, x: number, y: number): PictureRequest {
  const tile = `${frame.host}${frame.path}/${TILE_SIZE}/${z}/${x}/${y}`
  if (frame.source === 'rainviewer') return { url: `${tile}/2/1_1.png`, encoding: 'universalBlue' }
  // Raw reflectivity, not smoothed: LibreWXR smooths the bytes, and halfway between rain and snow lies extreme hail.
  // Every forecast run and the later measurement share one address; the query keeps them apart in all caches.
  return { url: `${tile}/0/0_1.webp?${isForecast(frame) ? `run=${frame.run}` : 'measured'}`, encoding: 'raw' }
}

/** Position in pixels of the whole world map at a zoom level (Web Mercator). */
export function worldPixel({ lat, lon }: Origin, zoom: number) {
  const size = TILE_SIZE * 2 ** zoom
  const sin = Math.sin((lat * Math.PI) / 180)
  return { x: ((lon + 180) / 360) * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size }
}

/** The estimated movement in whole pixels, taken at the place it was estimated for. */
function shiftInPixels({ shiftLat = 0, shiftLon = 0 }: RadarFrame, origin: Origin, zoom: number) {
  if (!shiftLat && !shiftLon) return { x: 0, y: 0 }
  const from = worldPixel(origin, zoom)
  const to = worldPixel({ lat: origin.lat + shiftLat, lon: origin.lon + shiftLon }, zoom)
  return { x: Math.round(to.x - from.x), y: Math.round(to.y - from.y) }
}

/** A block of whole tiles of one zoom level. */
export type TileBlock = { zoom: number; x: number; y: number; columns: number; rows: number }

/** The tiles a view of the map touches; the same function decides what the page's head script loads ahead. */
export function tilesInView(center: Origin, mapZoom: number, width: number, height: number): TileBlock {
  const zoom = Math.min(Math.round(mapZoom), RADAR_MAX_NATIVE_ZOOM)
  const middle = worldPixel(center, zoom)
  const scale = 2 ** (mapZoom - zoom) * TILE_SIZE
  const first = (position: number, size: number) => Math.floor(position / TILE_SIZE - size / 2 / scale)
  const count = (position: number, size: number) => Math.floor(position / TILE_SIZE + size / 2 / scale) - first(position, size) + 1
  return { zoom, x: first(middle.x, width), y: first(middle.y, height), columns: count(middle.x, width), rows: count(middle.y, height) }
}

/**
 * Which source tiles, and where in the block, make up a frame. A moved frame needs tiles from outside too: otherwise a
 * strip without rain opens on the side the rain is coming from.
 */
export function piecesOf(frame: RadarFrame, block: TileBlock, origin: Origin): Piece[] {
  const shift = shiftInPixels(frame, origin, block.zoom)
  const worldTiles = 2 ** block.zoom
  const pieces: Piece[] = []
  const lastX = Math.ceil(block.x + block.columns - shift.x / TILE_SIZE)
  const lastY = Math.ceil(block.y + block.rows - shift.y / TILE_SIZE)
  for (let y = Math.floor(block.y - shift.y / TILE_SIZE); y < lastY; y += 1) {
    if (y < 0 || y >= worldTiles) continue
    for (let x = Math.floor(block.x - shift.x / TILE_SIZE); x < lastX; x += 1) {
      const wrappedX = ((x % worldTiles) + worldTiles) % worldTiles
      pieces.push({
        ...tileRequest(frame, block.zoom, wrappedX, y),
        left: (x - block.x) * TILE_SIZE + shift.x,
        top: (y - block.y) * TILE_SIZE + shift.y,
      })
    }
  }
  return pieces
}
