import L from 'leaflet'
import { RADAR_MAX_NATIVE_ZOOM, RADAR_TILE_SIZE as TILE_SIZE } from '../config/radar'
import { CHMI_RADAR_MAP_BOUNDS } from './geo'
import type { RadarFrame } from './radarFrames'
import { crossfade, paintField, smoothField, withNoDataBorder, type RadarField, type RadarGrid, type RadarView } from './radarField'
import { createPictureLoader, pictureOf } from './radarPictures'
import { operaLookup } from './operaRadar'
import { NO_DATA_ALPHA, createPalette, placePicture } from './radarPixels'
import { piecesOf, tilesInView, type Origin, type Piece, type TileBlock } from './radarTiles'

const RADAR_OPACITY = 0.74

const { latMin, latMax, lonMin, lonMax } = CHMI_RADAR_MAP_BOUNDS
const CHMI_BOUNDS = L.latLngBounds([latMin, lonMin], [latMax, lonMax])

/** `incomplete` shows some of its tiles and will not get the others. */
export type FrameStatus = 'loading' | 'ready' | 'incomplete' | 'failed'

/** How far the rain of a point spreads. Wide enough for the cells of the coarsest source, which are about 2 km. */
const SMOOTHING_KM = 1.1
/** Ground covered by a pixel of the world map at zoom 0 on the equator. */
const EQUATOR_KM_PER_PIXEL = 40075 / TILE_SIZE
/** Drawn around the view, so that a short drag needs no new picture. */
const MARGIN = 0.2
/** Enough for a smooth picture of a large screen, and still a few milliseconds of work. */
const MAX_PIXELS = 400_000
const BLEND_MS = 220
const SOURCE_BLEND_MS = 360
/** On a device that draws slower than this the frames change at once; a stuttering blend looks worse than none. */
const BLEND_BUDGET_MS = 12

const reflectivity = createPalette('chmi')
const withSnow = createPalette('raw')
const paletteOf = (frame: RadarFrame) => frame.source === 'chmi' ? reflectivity : withSnow

function sameBlock(a: TileBlock | null, b: TileBlock) {
  return a?.zoom === b.zoom && a.x === b.x && a.y === b.y && a.columns === b.columns && a.rows === b.rows
}

type Rect = { left: number; top: number; right: number; bottom: number }

const intersection = (a: Rect, b: Rect): Rect => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})
const isInside = (inner: Rect, outer: Rect) =>
  inner.left >= outer.left && inner.top >= outer.top && inner.right <= outer.right && inner.bottom <= outer.bottom

const project = (point: L.LatLngExpression, zoom: number) => L.CRS.EPSG3857.latLngToPoint(L.latLng(point), zoom)
const unproject = (x: number, y: number, zoom: number) => L.CRS.EPSG3857.pointToLatLng(L.point(x, y), zoom)

/** Where ČHMÚ's image lies among the pixels of the world map. */
function chmiRect(zoom: number): Rect {
  const { x: left, y: top } = project(CHMI_BOUNDS.getNorthWest(), zoom)
  const { x: right, y: bottom } = project(CHMI_BOUNDS.getSouthEast(), zoom)
  return { left, top, right, bottom }
}

function blockRect({ x, y, columns, rows }: TileBlock): Rect {
  return { left: x * TILE_SIZE, top: y * TILE_SIZE, right: (x + columns) * TILE_SIZE, bottom: (y + rows) * TILE_SIZE }
}

/**
 * Draws radar frames into the map. One canvas covers the view with a little around it. All sources go the same way: their
 * pixels become one grid of rain strengths, the grid is smoothed over the same distance and coloured by the same palette.
 */
export function createRadarPainter(map: L.Map, origin: Origin, onProgress: () => void) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  // Leaflet's SVG overlay places any element; a canvas saves encoding every frame into an image.
  const overlay = L.svgOverlay(canvas as unknown as SVGElement, CHMI_BOUNDS, { opacity: RADAR_OPACITY })
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let coverage: L.TileLayer | null = null

  const loader = createPictureLoader((url) => {
    if (shown && pieces(shown).some((piece) => piece.url === url)) draw(false)
    onProgress()
  })
  let shown: RadarFrame | null = null
  let visible: RadarFrame | null = null
  let snow = false
  let upcoming: RadarFrame[] = []
  let block: TileBlock | null = null
  let opera: ReturnType<typeof operaLookup> | null = null
  let drawn: { mapZoom: number; rect: Rect; view: RadarView; sigma: number } | null = null
  let paintedView: RadarView | null = null
  let pixels: ImageData | null = null
  let field: RadarField | null = null
  /** The memory of the last but one frame serves the next one. */
  let spare: RadarField | null = null
  let blending = 0
  let paintMs = 0
  let removed = false

  function pieces(frame: RadarFrame): Piece[] {
    if (frame.source === 'opera') {
      return opera?.tiles.map((operaTile) => ({
        url: `${frame.url}&level=${opera.level}&tile=${operaTile}`, operaTile, encoding: 'raw', left: 0, top: 0,
      })) ?? []
    }
    if (frame.source === 'chmi') return [{ url: frame.url, encoding: 'chmi', left: 0, top: 0 }]
    return block ? piecesOf(frame, block, origin) : []
  }

  /** Returns whether the canvas now covers another part of the world and has to be painted again. */
  function followView() {
    const center = map.getCenter()
    const mapZoom = map.getZoom()
    const { x: screenWidth, y: screenHeight } = map.getSize()
    const inView = tilesInView({ lat: center.lat, lon: center.lng }, mapZoom, screenWidth, screenHeight)
    const { zoom } = inView
    /** Pixels of the screen for one of the world map at the zoom of the tiles. */
    const scale = 2 ** (mapZoom - zoom)
    const middle = project(center, zoom)
    const around = (margin: number): Rect => {
      const x = (screenWidth / scale) * (0.5 + margin)
      const y = (screenHeight / scale) * (0.5 + margin)
      return { left: middle.x - x, top: middle.y - y, right: middle.x + x, bottom: middle.y + y }
    }
    const available = blockRect(inView)
    if (drawn?.mapZoom === mapZoom && sameBlock(block, inView) && isInside(intersection(around(0), available), drawn.rect)) {
      if (shown.source === 'opera' && !opera) opera = operaLookup(block, drawn.rect)
      return false
    }

    block = inView
    const rect = intersection(around(MARGIN), available)
    opera = shown.source === 'opera' ? operaLookup(block, rect) : null
    const width = Math.max(0, rect.right - rect.left)
    const height = Math.max(0, rect.bottom - rect.top)
    const sigma = Math.max(0.6, (SMOOTHING_KM * 2 ** zoom) / (EQUATOR_KM_PER_PIXEL * Math.cos((center.lat * Math.PI) / 180)))
    // A blurred picture needs no more pixels than its blur is wide; the browser fills in the rest.
    const perPixel = Math.max(Math.min(3, Math.max(1, sigma * scale * 0.6)) / scale, Math.sqrt((width * height) / MAX_PIXELS))
    const view = { left: rect.left, top: rect.top, width, height, columns: Math.ceil(width / perPixel), rows: Math.ceil(height / perPixel) }
    drawn = { mapZoom, rect, view, sigma }
    return true
  }

  function gridOf(frame: RadarFrame): RadarGrid | null {
    if (frame.source === 'opera') {
      const tiles: Uint8Array[] = []
      for (const { url, operaTile } of pieces(frame)) tiles[operaTile] = pictureOf(url)?.levels
      return opera.grid(tiles)
    }
    if (frame.source === 'chmi') {
      const picture = pictureOf(frame.url)
      if (!picture) return null
      const { left, top, right, bottom } = chmiRect(block.zoom)
      return withNoDataBorder({ ...picture, left, top, stepX: (right - left) / picture.width, stepY: (bottom - top) / picture.height })
    }
    const area = { width: block.columns * TILE_SIZE, height: block.rows * TILE_SIZE }
    const levels = new Uint8Array(area.width * area.height)
    for (const { url, left, top } of pieces(frame)) {
      const picture = pictureOf(url)
      if (picture) placePicture(levels, area, picture, left, top)
    }
    return { levels, ...area, left: block.x * TILE_SIZE, top: block.y * TILE_SIZE, stepX: 1, stepY: 1 }
  }

  function paint(before: RadarField | null = null, share = 1) {
    if (!pixels || !visible) return
    const startedAt = performance.now()
    if (field) paintField(pixels.data, paletteOf(visible), field, before, share)
    else pixels.data.fill(0)
    context.putImageData(pixels, 0, 0)
    paintMs = performance.now() - startedAt
  }

  function animate(duration: number, render: (share: number) => void) {
    const startedAt = performance.now()
    const step = (now: number) => {
      const share = Math.max(0, Math.min(1, (now - startedAt) / duration))
      render(share)
      if (share < 1) blending = requestAnimationFrame(step)
    }
    blending = requestAnimationFrame(step)
  }

  function draw(blend: boolean) {
    if (!drawn || !shown || !drawn.view.columns || !drawn.view.rows) return
    const changing = visible !== null && visible.source !== shown.source
    // Keep the previous source visible until the whole new viewport is available, even on a slow connection.
    if (changing && status(shown) !== 'ready') return
    cancelAnimationFrame(blending)
    const { view, rect } = drawn
    if (paintedView !== view) {
      field = null
      spare = null
      pixels = new ImageData(view.columns, view.rows)
      canvas.width = view.columns
      canvas.height = view.rows
      overlay.setBounds(L.latLngBounds(unproject(rect.left, rect.top, block.zoom), unproject(rect.right, rect.bottom, block.zoom)))
      paintedView = view
    }
    setCoverage(shown)
    visible = shown
    snow = pieces(shown).some(({ url }) => pictureOf(url)?.snow)
    const before = field
    const grid = gridOf(shown)
    field = grid && smoothField(grid, view, drawn.sigma, spare?.values)
    spare = before
    if (changing && before && field && !reducedMotion.matches) {
      const from = pixels.data.slice()
      const to = new Uint8ClampedArray(from.length)
      paintField(to, paletteOf(shown), field)
      animate(SOURCE_BLEND_MS, (t) => {
        crossfade(pixels.data, from, to, t * t * (3 - 2 * t))
        context.putImageData(pixels, 0, 0)
      })
      return
    }
    if (!blend || !before || !field || reducedMotion.matches || paintMs > BLEND_BUDGET_MS) return paint()
    animate(BLEND_MS, (share) => paint(share < 1 ? before : null, share))
  }

  function refresh(blend = false) {
    loader.want(pieces(shown), upcoming.flatMap(pieces))
    draw(blend)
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
          opacity: RADAR_OPACITY * NO_DATA_ALPHA,
          zIndex: 2,
        }).addTo(map)
      : null
  }

  function show(frame: RadarFrame | null, next: RadarFrame[]) {
    if (removed) return
    const isAnother = shown?.id !== frame?.id
    shown = frame
    upcoming = next
    if (!frame) {
      cancelAnimationFrame(blending)
      setCoverage(null)
      visible = null
      snow = false
      paintedView = null
      overlay.remove()
      loader.stop()
      return
    }
    const hasMoved = followView()
    overlay.addTo(map)
    if (isAnother || hasMoved) {
      refresh(status(frame) === 'ready')
      return
    }
    // The same picture, but the list of the others or their state may have changed.
    loader.want(pieces(shown), upcoming.flatMap(pieces))
    onProgress()
  }

  function status(frame: RadarFrame): FrameStatus {
    const urls = pieces(frame).map(({ url }) => url)
    if (frame.source === 'opera' && opera && !urls.length) return 'ready'
    if (urls.some((url) => loader.hasFailed(url) && !loader.isLoaded(url))) return urls.some(loader.isLoaded) ? 'incomplete' : 'failed'
    return urls.length && urls.every(loader.isLoaded) ? 'ready' : 'loading'
  }

  function remove() {
    show(null, [])
    removed = true
    map.off('move zoomend resize', onMove)
  }

  return { show, status, displayed: () => ({ visible, snow }), remove }
}

export type RadarPainter = ReturnType<typeof createRadarPainter>
