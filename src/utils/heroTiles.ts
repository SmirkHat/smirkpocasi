export const HERO_TILE_SIZE = 256
export const HERO_ZOOM_CZ = 13
export const HERO_ZOOM_WORLD = 12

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

/**
 * Compute the minimal grid of 256 px Web Mercator tiles covering a hero box of `width × height`
 * centered directly on `(lat, lon)`. Zero Leaflet overhead and aligned with EPSG:3857 radar layers.
 */
export function computeHeroTiles(
  lat: number,
  lon: number,
  width: number,
  height: number,
): HeroTileGrid | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (width <= 0 || height <= 0) return null

  const isCzech = isInCzechBounds(lat, lon)
  const zoom = isCzech ? HERO_ZOOM_CZ : HERO_ZOOM_WORLD
  const { x: fx, y: fy, n } = projectToTile(lat, lon, zoom)

  const halfW = width / 2
  const halfH = height / 2
  let minX = Math.floor(fx - halfW / HERO_TILE_SIZE)
  let maxX = Math.floor(fx + halfW / HERO_TILE_SIZE)
  let minY = Math.max(0, Math.floor(fy - halfH / HERO_TILE_SIZE))
  let maxY = Math.min(n - 1, Math.floor(fy + halfH / HERO_TILE_SIZE))

  if (maxX - minX + 1 > MAX_COLS) {
    const center = Math.floor(fx)
    minX = center - Math.floor(MAX_COLS / 2)
    maxX = minX + MAX_COLS - 1
  }
  if (maxY - minY + 1 > MAX_ROWS) {
    const center = Math.floor(fy)
    minY = Math.max(0, center - Math.floor(MAX_ROWS / 2))
    maxY = Math.min(n - 1, minY + MAX_ROWS - 1)
  }

  const tiles: HeroTile[] = []
  for (let ty = minY; ty <= maxY; ty += 1) {
    for (let tx = minX; tx <= maxX; tx += 1) {
      const wrappedX = wrapTileX(tx, n)
      const left = Math.round(halfW + (tx - fx) * HERO_TILE_SIZE)
      const top = Math.round(halfH + (ty - fy) * HERO_TILE_SIZE)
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

  return { isCzech, zoom, tiles }
}
