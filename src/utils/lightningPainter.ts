import L from 'leaflet'
import { thinOut, type Flash } from './lightning'

/** How far beyond the edges the canvas reaches, as a part of the map, so that dragging does not uncover bare strips. */
const MARGIN = 0.25
/** Sharper than this costs memory and shows no difference on a drawing this small. */
const MAX_PIXEL_RATIO = 2
/** Leaflet's own stylesheet puts the radar's canvas at 100 and the marker of the place at 200. */
const ABOVE_RADAR = 150
/** In screen pixels. A bolt is 17 high. */
const SPACING = 20
/** A bolt around its middle, in screen pixels. White with a dark edge stands out from every colour of the radar. */
const BOLT = [[1.5, -8.5], [-5, 1.5], [-0.5, 1.5], [-2.5, 8.5], [5, -2.5], [0.5, -2.5], [3, -8.5]]

/** Draws flashes into the map at one size on every zoom. Nothing here moves on its own. */
export function createLightningPainter(map: L.Map) {
  const canvas = document.createElement('canvas')
  // Leaflet hides this class while it animates a zoom.
  canvas.className = 'leaflet-zoom-hide'
  Object.assign(canvas.style, { position: 'absolute', pointerEvents: 'none', zIndex: String(ABOVE_RADAR) })
  let flashes: Flash[] = []

  function draw() {
    if (!flashes.length) {
      canvas.remove()
      return
    }
    const size = map.getSize()
    const margin = L.point(Math.round(size.x * MARGIN), Math.round(size.y * MARGIN))
    const area = size.add(margin.multiplyBy(2))
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
    // Setting the size also clears the canvas.
    canvas.width = area.x * ratio
    canvas.height = area.y * ratio
    Object.assign(canvas.style, { width: `${area.x}px`, height: `${area.y}px`, visibility: 'visible' })
    if (!canvas.isConnected) map.getPane('overlayPane').append(canvas)
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint(margin.multiplyBy(-1)))

    const context = canvas.getContext('2d')
    context.scale(ratio, ratio)
    context.lineJoin = 'round'
    context.lineWidth = 3
    context.strokeStyle = '#0f172a'
    context.fillStyle = '#ffffff'
    const inView = flashes.flatMap(({ lat, lon, opacity }) => {
      const { x, y } = map.latLngToContainerPoint([lat, lon]).add(margin)
      return x < -10 || y < -10 || x > area.x + 10 || y > area.y + 10 ? [] : [{ x, y, opacity }]
    })
    for (const { x, y, opacity } of thinOut(inView, SPACING)) {
      context.globalAlpha = opacity
      context.beginPath()
      for (const [dx, dy] of BOLT) context.lineTo(x + dx, y + dy)
      context.closePath()
      context.stroke()
      context.fill()
    }
  }

  function hide() {
    canvas.style.visibility = 'hidden'
  }

  map.on('moveend zoomend resize', draw)
  map.on('zoomstart', hide)

  return {
    show(next: Flash[]) {
      flashes = next
      draw()
    },
    remove() {
      flashes = []
      map.off('moveend zoomend resize', draw)
      map.off('zoomstart', hide)
      canvas.remove()
    },
  }
}
