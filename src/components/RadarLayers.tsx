import { useEffect, useRef, useState, type RefObject } from 'react'
import { CircleMarker, Tooltip, useMap } from 'react-leaflet'
import type { Flash } from '../utils/lightning'
import { createLightningPainter } from '../utils/lightningPainter'
import type { RadarFrame } from '../utils/radarFrames'
import { createRadarPainter, type FrameStatus, type RadarPainter } from '../utils/radarPainter'

export type RadarProgress = { statuses: Record<string, FrameStatus>; snow: boolean; visible: RadarFrame | null }

/** Draws the radar into the map and reports which frames are ready to be shown. */
export function RadarPicture({ frames, index, preload, lat, lon, now, onProgress }: {
  frames: RadarFrame[]
  index: number
  preload: boolean
  lat: number
  lon: number
  now: number
  onProgress: (progress: RadarProgress) => void
}) {
  const map = useMap()
  const [painter, setPainter] = useState<RadarPainter | null>(null)
  const report = useRef(() => {})
  const readySource = useRef<RadarFrame['source'] | null>(null)

  useEffect(() => {
    const created = createRadarPainter(map, { lat, lon }, () => report.current())
    readySource.current = null
    setPainter(created)
    return () => created.remove()
  }, [lat, lon, map])

  useEffect(() => {
    if (!painter) return
    const frame = frames[index] ?? null
    // The picture the user waits for goes first and alone; the others in the order they will be played.
    const show = () => painter.show(frame, preload && frame?.source === readySource.current ? [...frames.slice(index + 1), ...frames.slice(0, index)] : [])
    report.current = () => {
      if (frame && readySource.current !== frame.source && painter.status(frame) === 'ready') {
        readySource.current = frame.source
        if (preload) {
          show()
          return
        }
      }
      onProgress({ statuses: Object.fromEntries(frames.map((entry) => [entry.id, painter.status(entry)])), ...painter.displayed() })
    }
    show()
    // `now` makes the map ask again for pictures that failed a while ago.
  }, [frames, index, now, onProgress, painter, preload])

  return null
}

export function LightningPicture({ flashes }: { flashes: Flash[] }) {
  const map = useMap()
  const [painter, setPainter] = useState<ReturnType<typeof createLightningPainter> | null>(null)

  useEffect(() => {
    const created = createLightningPainter(map)
    setPainter(created)
    return () => created.remove()
  }, [map])

  useEffect(() => painter?.show(flashes), [flashes, painter])

  return null
}

/** Puts the place into the middle of what is left of the map above a panel as wide as the map. */
export function Recenter({ center, zoom, panel }: { center: [number, number]; zoom: number; panel: RefObject<HTMLElement | null> }) {
  const map = useMap()

  useEffect(() => {
    const [lat, lon] = center
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return
    map.stop()
    // Not above a narrower one: buttons and keys zoom to the middle of the whole map and would push the place out of it.
    const covered = panel.current?.offsetWidth === map.getSize().x ? panel.current.offsetHeight : 0
    const middle = map.project([lat, lon], zoom).add([0, covered / 2])
    map.setView(map.unproject(middle, zoom), zoom, { animate: false })
    const raf = window.requestAnimationFrame(() => {
      if (map.getContainer().isConnected) map.invalidateSize({ animate: false })
    })
    return () => {
      window.cancelAnimationFrame(raf)
      // Leaving the page removes the map before this runs, and stopping a removed map throws,
      // which takes the next page down with it.
      if (map.getContainer().isConnected) map.stop()
    }
  }, [center, map, panel, zoom])

  return null
}

/** The dark ring parts it from the colours of the radar, whatever the colour of the temperature. */
export function LocationMarker({ position, label, interactive }: { position: [number, number]; label?: string; interactive: boolean }) {
  if (!Number.isFinite(position[0]) || !Number.isFinite(position[1])) return null

  return (
    <CircleMarker center={position} interactive={interactive} className="fill-primary stroke-background" pathOptions={{ weight: 3, fillOpacity: 1 }} radius={8}>
      {label ? (
        <Tooltip direction="top" offset={[0, -8]} opacity={1}>
          {label}
        </Tooltip>
      ) : null}
    </CircleMarker>
  )
}
