import L from 'leaflet'
import { BASEMAP_MAX_ZOOM, WORLD_UNITS, loadBasemap, partFor, placeLabels, touches, type BasemapPart, type Label, type PartName, type Path } from './basemap'

/** Quiet on purpose: the only colour on the map belongs to the rain, the rivers and the air. */
const LAND = '#171a1f'
const WATER = '#0b0f14'
const LINES = [
  { layer: 'rivers', color: '#0b0f14', width: 1.4, from: 6 },
  { layer: 'roads', color: '#252a31', width: 1.2, from: 7 },
  { layer: 'regions', color: '#2b3038', width: 1, from: 7 },
  { layer: 'borders', color: '#565c67', width: 1.2, from: 0 },
] as const
const LABELS = {
  country: { font: '600 11px', color: '#747a86', spacing: '2px' },
  city: { font: '600 13px', color: '#c6cad2', spacing: '0px' },
  town: { font: '500 12px', color: '#9297a2', spacing: '0px' },
}
const FONT = '"Inclusive Sans", sans-serif'
const LINE_HEIGHT = 14
/** Between a town's dot and its name. */
const DOT_GAP = 5
/** Around each name, so that two never read as one. */
const PADDING = 5
/** Sharper than this costs memory and shows no difference on a dark map. */
const MAX_PIXEL_RATIO = 2
/** How far beyond the edges the names reach, as a part of the map. */
const MARGIN = 0.3
/** Above the radar at 100, under the flashes at 150 and the dots at 200. */
const ABOVE_RADAR = 120
/** Dots of stations would otherwise hide the letters of the town they stand in. The town then has no dot of its own. */
const ABOVE_DOTS = 250

const pixelRatio = () => Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)

function trace(context: CanvasRenderingContext2D, { points }: Path) {
  context.moveTo(points[0], points[1])
  for (let i = 2; i < points.length; i += 2) context.lineTo(points[i], points[i + 1])
}

function tileArea({ x, y, z }: L.Coords, size: number) {
  const unit = WORLD_UNITS / (size * 2 ** z)
  return { left: x * size * unit, top: y * size * unit, right: (x + 1) * size * unit, bottom: (y + 1) * size * unit }
}

function drawTile(canvas: HTMLCanvasElement, { shapes }: BasemapPart, { x, y, z }: L.Coords, size: number) {
  const ratio = pixelRatio()
  const unit = WORLD_UNITS / (size * 2 ** z)
  const area = tileArea({ x, y, z } as L.Coords, size)
  const context = canvas.getContext('2d')
  context.fillStyle = WATER
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.setTransform(ratio / unit, 0, 0, ratio / unit, -x * size * ratio, -y * size * ratio)
  context.lineJoin = 'round'

  for (const [layer, color] of [['land', LAND], ['water', WATER]] as const) {
    context.beginPath()
    for (const path of shapes[layer]) if (touches(path, area)) trace(context, path)
    context.fillStyle = color
    context.fill('evenodd')
  }
  for (const { layer, color, width, from } of LINES) {
    if (z < from) continue
    context.beginPath()
    for (const path of shapes[layer]) if (touches(path, area)) trace(context, path)
    context.strokeStyle = color
    context.lineWidth = width * unit
    context.stroke()
  }
}

const ShapesLayer = L.GridLayer.extend({
  createTile(this: L.GridLayer, coords: L.Coords, done: L.DoneCallback) {
    const canvas = document.createElement('canvas')
    const size = this.getTileSize()
    canvas.width = size.x * pixelRatio()
    canvas.height = size.y * pixelRatio()
    loadBasemap(partFor(tileArea(coords, size.x))).then((part) => {
      drawTile(canvas, part, coords, size.x)
      done(undefined, canvas)
    }, (error) => done(error, canvas))
    return canvas
  },
}) as unknown as new (options: L.GridLayerOptions) => L.GridLayer

/** Names of towns lie above the radar, so that they can be read through heavy rain. */
function createLabels(map: L.Map, hasDots: boolean) {
  const canvas = document.createElement('canvas')
  // Leaflet hides this class while it animates a zoom.
  canvas.className = 'leaflet-zoom-hide'
  Object.assign(canvas.style, { position: 'absolute', pointerEvents: 'none', zIndex: String(hasDots ? ABOVE_DOTS : ABOVE_RADAR) })
  const context = canvas.getContext('2d')
  const widths = new Map<string, number>()
  const parts = new Map<PartName, BasemapPart>()
  let removed = false

  function write({ kind }: Label) {
    context.font = `${LABELS[kind].font} ${FONT}`
    context.letterSpacing = LABELS[kind].spacing
  }

  function widthOf(label: Label) {
    const key = `${label.kind}${label.text}`
    if (!widths.has(key)) {
      write(label)
      widths.set(key, context.measureText(label.text).width)
    }
    return widths.get(key)
  }

  function draw() {
    const zoom = map.getZoom()
    if (!parts.size || zoom > BASEMAP_MAX_ZOOM) {
      canvas.remove()
      return
    }
    const size = map.getSize()
    const margin = L.point(Math.round(size.x * MARGIN), Math.round(size.y * MARGIN))
    const area = size.add(margin.multiplyBy(2))
    const ratio = pixelRatio()
    const scale = (256 * 2 ** zoom) / WORLD_UNITS
    const corner = map.getPixelBounds().min.subtract(margin)
    // Setting the size also clears the canvas.
    canvas.width = area.x * ratio
    canvas.height = area.y * ratio
    Object.assign(canvas.style, { width: `${area.x}px`, height: `${area.y}px`, visibility: 'visible' })
    if (!canvas.isConnected) map.getPane('overlayPane').append(canvas)
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint(margin.multiplyBy(-1)))

    const isFar = partFor({ left: corner.x / scale, top: corner.y / scale, right: (corner.x + area.x) / scale, bottom: (corner.y + area.y) / scale }) === 'world'
    if (isFar) void show('world')
    const labels = [parts.get('near'), isFar ? parts.get('world') : null].flatMap((part) => part?.labels ?? [])
    // The names of both files together, and the most important ones still first.
    if (isFar) labels.sort((a, b) => a.zoom - b.zoom)
    const placed = placeLabels(labels, zoom, (label) => {
      const x = label.x * scale - corner.x
      const y = label.y * scale - corner.y
      if (x < 0 || y < 0 || x > area.x || y > area.y) return null
      const half = widthOf(label) / 2 + PADDING
      const bottom = label.kind === 'country' ? y + LINE_HEIGHT / 2 : y + DOT_GAP / 2
      return { x, y, left: x - half, right: x + half, top: bottom - LINE_HEIGHT - DOT_GAP, bottom }
    })
    context.scale(ratio, ratio)
    context.textAlign = 'center'
    context.lineJoin = 'round'
    context.lineWidth = 3
    context.strokeStyle = LAND
    for (const { x, y, label } of placed) {
      write(label)
      context.fillStyle = LABELS[label.kind].color
      const text = label.kind === 'country' ? label.text.toLocaleUpperCase('cs-CZ') : label.text
      const line = label.kind === 'country' ? y + 4 : y - DOT_GAP
      context.strokeText(text, x, line)
      context.fillText(text, x, line)
      if (label.kind === 'country' || hasDots) continue
      context.beginPath()
      context.arc(x, y, label.kind === 'city' ? 2 : 1.5, 0, 2 * Math.PI)
      context.stroke()
      context.fill()
    }
  }

  function hide() {
    canvas.style.visibility = 'hidden'
  }

  async function show(name: PartName) {
    if (parts.has(name)) return
    try {
      // Measured with another font, the names would be drawn over each other once theirs arrives.
      const [part] = await Promise.all([loadBasemap(name), ...Object.values(LABELS).map(({ font }) => document.fonts.load(`${font} ${FONT}`))])
      if (removed || parts.has(name)) return
      parts.set(name, part as BasemapPart)
      draw()
    } catch {
      // The shapes report a file that is missing. A map without names still shows the weather.
    }
  }

  map.on('moveend zoomend resize', draw)
  map.on('zoomstart', hide)
  void show('near')

  return {
    remove() {
      removed = true
      map.off('moveend zoomend resize', draw)
      map.off('zoomstart', hide)
      canvas.remove()
    },
  }
}

/** Adds the map to a Leaflet one. `onFailure` is told when the file cannot be loaded. */
export function createBasemap(map: L.Map, onFailure: () => void, { hasDots = false } = {}) {
  const shapes = new ShapesLayer({ maxZoom: BASEMAP_MAX_ZOOM, keepBuffer: 3, updateWhenZooming: false }).addTo(map)
  const labels = createLabels(map, hasDots)
  let removed = false
  loadBasemap().catch(() => {
    if (!removed) onFailure()
  })
  return {
    remove() {
      removed = true
      shapes.remove()
      labels.remove()
    },
  }
}
