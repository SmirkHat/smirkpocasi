import L from 'leaflet'
import { RADAR_MAX_NATIVE_ZOOM, RADAR_TILE_SIZE as TILE_SIZE } from '../config/radar'
import { CHMI_RADAR_MAP_BOUNDS, CHMI_RADAR_IMAGE } from './geo'
import type { RadarFrame } from './radarFrames'
import { createPictureLoader, pictureOf } from './radarPictures'
import { createPalette, drawPicture, type RadarEncoding } from './radarPixels'
import { piecesOf, tilesInView, type Origin, type Piece, type TileBlock } from './radarTiles'

const RADAR_OPACITY = 0.7
/** Together with the opacity above it matches the "outside the range" pixels inside ČHMÚ's image. */
const NO_DATA_STYLE = { stroke: false, fillColor: '#94a3b8', fillOpacity: 0.16, interactive: false }

const { latMin, latMax, lonMin, lonMax } = CHMI_RADAR_MAP_BOUNDS
const CHMI_BOUNDS = L.latLngBounds([latMin, lonMin], [latMax, lonMax])
const CHMI_OUTLINE: L.LatLngTuple[] = [[latMin, lonMin], [latMax, lonMin], [latMax, lonMax], [latMin, lonMax]]
const WORLD: L.LatLngTuple[] = [[-85, -540], [85, -540], [85, 540], [-85, 540]]

/** `incomplete` shows some of its tiles and will not get the others. */
export type FrameStatus = 'loading' | 'ready' | 'incomplete' | 'failed'

const palettes = new Map<RadarEncoding, Uint32Array>()
function paletteOf(encoding: RadarEncoding) {
  if (!palettes.has(encoding)) palettes.set(encoding, createPalette(encoding))
  return palettes.get(encoding)
}

function boundsOf({ zoom, x, y, columns, rows }: TileBlock) {
  const corner = (tileX: number, tileY: number) => L.CRS.EPSG3857.pointToLatLng(L.point(tileX * TILE_SIZE, tileY * TILE_SIZE), zoom)
  return L.latLngBounds(corner(x, y), corner(x + columns, y + rows))
}

function sameBlock(a: TileBlock | null, b: TileBlock) {
  return a?.zoom === b.zoom && a.x === b.x && a.y === b.y && a.columns === b.columns && a.rows === b.rows
}

/**
 * Draws radar frames into the map. One canvas in the radar's own resolution covers the whole view and only its pixels
 * change, so the next frame appears at once and no seams show between tiles.
 */
export function createRadarPainter(map: L.Map, origin: Origin, onProgress: () => void) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  // Leaflet's SVG overlay places any element; a canvas saves encoding every frame into an image.
  const overlay = L.svgOverlay(canvas as unknown as SVGElement, CHMI_BOUNDS, { opacity: RADAR_OPACITY })
  const outsideChmi = L.polygon([WORLD, CHMI_OUTLINE], NO_DATA_STYLE)
  let coverage: L.TileLayer | null = null

  const loader = createPictureLoader((url) => {
    if (shown && pieces(shown).some((piece) => piece.url === url)) paint()
    onProgress()
  })
  let shown: RadarFrame | null = null
  let upcoming: RadarFrame[] = []
  let block: TileBlock | null = null
  let area: 'chmi' | 'tiles' | null = null
  let pixels: ImageData | null = null
  let removed = false

  function pieces(frame: RadarFrame): Piece[] {
    if (frame.source === 'chmi') return [{ url: frame.url, encoding: 'chmi', left: 0, top: 0 }]
    return block ? piecesOf(frame, block, origin) : []
  }

  function setArea(bounds: L.LatLngBounds, width: number, height: number) {
    canvas.width = width
    canvas.height = height
    pixels = new ImageData(width, height)
    overlay.setBounds(bounds)
  }

  /** Returns whether the canvas now covers another part of the world and has to be painted again. */
  function followView() {
    if (shown?.source === 'chmi') {
      if (area === 'chmi') return false
      area = 'chmi'
      setArea(CHMI_BOUNDS, CHMI_RADAR_IMAGE.width, CHMI_RADAR_IMAGE.height)
      return true
    }
    const { lat, lng } = map.getCenter()
    const { x: width, y: height } = map.getSize()
    const inView = tilesInView({ lat, lon: lng }, map.getZoom(), width, height)
    if (area === 'tiles' && sameBlock(block, inView)) return false
    area = 'tiles'
    block = inView
    setArea(boundsOf(block), block.columns * TILE_SIZE, block.rows * TILE_SIZE)
    return true
  }

  function paint() {
    if (!shown || !pixels) return
    const target = new Uint32Array(pixels.data.buffer)
    target.fill(0)
    for (const { url, encoding, left, top } of pieces(shown)) {
      const picture = pictureOf(url)
      if (picture) drawPicture(target, pixels, picture, paletteOf(encoding), left, top)
    }
    context.putImageData(pixels, 0, 0)
  }

  function refresh() {
    loader.want(pieces(shown), upcoming.flatMap(pieces))
    paint()
    onProgress()
  }

  function onMove() {
    if (shown && followView()) refresh()
  }
  map.on('move zoomend resize', onMove)

  function setCoverage(frame: RadarFrame | null) {
    const wanted = frame?.source === 'rainviewer'
    if (wanted === Boolean(coverage)) return
    coverage?.remove()
    coverage = wanted
      ? L.tileLayer(`${frame.host}/v2/coverage/0/${TILE_SIZE}/{z}/{x}/{y}/0/0_0.png`, {
          // Black where no radar reaches; turned light to be seen on the dark map.
          className: 'invert',
          maxNativeZoom: RADAR_MAX_NATIVE_ZOOM,
          opacity: NO_DATA_STYLE.fillOpacity,
          zIndex: 2,
        }).addTo(map)
      : null
  }

  function show(frame: RadarFrame | null, next: RadarFrame[]) {
    if (removed) return
    shown = frame
    upcoming = next
    setCoverage(frame)
    if (frame?.source === 'chmi') outsideChmi.addTo(map)
    else outsideChmi.remove()
    if (!frame) {
      overlay.remove()
      loader.stop()
      return
    }
    followView()
    overlay.addTo(map)
    refresh()
  }

  function status(frame: RadarFrame): FrameStatus {
    const urls = pieces(frame).map(({ url }) => url)
    if (urls.some((url) => loader.hasFailed(url) && !loader.isLoaded(url))) return urls.some(loader.isLoaded) ? 'incomplete' : 'failed'
    return urls.length && urls.every(loader.isLoaded) ? 'ready' : 'loading'
  }

  const showsSnow = () => Boolean(shown) && pieces(shown).some(({ url }) => pictureOf(url)?.snow)

  function remove() {
    show(null, [])
    removed = true
    map.off('move zoomend resize', onMove)
  }

  return { show, status, showsSnow, remove }
}

export type RadarPainter = ReturnType<typeof createRadarPainter>
