export const HERO_TILE_SIZE = 256
export const HERO_ZOOM_CZ = 13
export const HERO_ZOOM_WORLD = 12

/** Tighter framing for smaller settlements so border villages stay focused on the place itself. */
export function heroZoomFor(isCzech: boolean, population?: number | null) {
  if (isCzech) {
    if (population == null || !Number.isFinite(population) || population <= 0) return 15
    if (population >= 250_000) return HERO_ZOOM_CZ
    if (population >= 40_000) return 14
    if (population >= 5_000) return 15
    return 16
  }
  if (population != null && Number.isFinite(population) && population > 0 && population < 20_000) return 14
  return HERO_ZOOM_WORLD
}

const EARTH_KM = 40_075

/** How many pixels of the photo one kilometre on the ground takes. */
export function heroPixelsPerKm(lat: number, lon: number, population?: number | null) {
  const zoom = heroZoomFor(isInCzechBounds(lat, lon), population)
  return (HERO_TILE_SIZE * 2 ** zoom) / (EARTH_KM * Math.cos((lat * Math.PI) / 180))
}

const MAX_LAT = 85.05112878
const MAX_COLS = 11
const MAX_ROWS = 4

export type HeroTile = {
  key: string
  x: number
  y: number
  z: number
  left: number
  top: number
  url: string
  fallbackUrl?: string
}

export type HeroTileGrid = {
  isCzech: boolean
  zoom: number
  tileSize: number
  tiles: HeroTile[]
}

/** Generous bounding box covering the whole Czech Republic; border cutouts are filled by Sentinel-2 underneath. */
export function isInCzechBounds(lat: number, lon: number) {
  return lat >= 48.55 && lat <= 51.06 && lon >= 12.09 && lon <= 18.86
}

/** Fractional Web Mercator tile coordinates for a WGS-84 point at zoom `z`. */
export function projectToTile(lat: number, lon: number, zoom: number) {
  const clampedLat = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat))
  const n = 2 ** zoom
  const x = ((lon + 180) / 360) * n
  const rad = (clampedLat * Math.PI) / 180
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n
  return { x, y, n }
}

function wrapTileX(x: number, n: number) {
  return ((x % n) + n) % n
}

export function sentinelTileUrl(z: number, x: number, y: number) {
  return `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/${z}/${y}/${x}.jpg`
}

export function cuzkOrtofotoTileUrl(z: number, x: number, y: number) {
  return `https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/${z}/${y}/${x}`
}

/** Cover the whole hero with a bounded number of square Web Mercator tiles. */
export function computeHeroTiles(
  lat: number,
  lon: number,
  width: number,
  height: number,
  population?: number | null,
): HeroTileGrid | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null

  const isCzech = isInCzechBounds(lat, lon)
  const zoom = heroZoomFor(isCzech, population)
  const { x: fx, y: fy, n } = projectToTile(lat, lon, zoom)

  // The two partial tiles at opposite edges can cost one extra row or column.
  const tileSize = Math.max(HERO_TILE_SIZE, Math.ceil(width / (MAX_COLS - 1)), Math.ceil(height / (MAX_ROWS - 1)))
  const originX = Math.round(fx * tileSize - width / 2)
  const originY = Math.max(0, Math.min(n * tileSize - Math.ceil(height), Math.round(fy * tileSize - height / 2)))
  const minX = Math.floor(originX / tileSize)
  const minY = Math.floor(originY / tileSize)
  const maxX = Math.ceil((originX + width) / tileSize) - 1
  const maxY = Math.ceil((originY + height) / tileSize) - 1

  const tiles: HeroTile[] = []
  for (let ty = minY; ty <= maxY; ty += 1) {
    for (let tx = minX; tx <= maxX; tx += 1) {
      const wrappedX = wrapTileX(tx, n)
      const left = tx * tileSize - originX
      const top = ty * tileSize - originY
      const sentinel = sentinelTileUrl(zoom, wrappedX, ty)
      tiles.push({
        key: `${isCzech ? 'cz' : 'eu'}:${zoom}:${wrappedX}:${ty}`,
        x: wrappedX,
        y: ty,
        z: zoom,
        left,
        top,
        url: isCzech ? cuzkOrtofotoTileUrl(zoom, wrappedX, ty) : sentinel,
        fallbackUrl: isCzech ? sentinel : undefined,
      })
    }
  }

  return { isCzech, zoom, tileSize, tiles }
}
