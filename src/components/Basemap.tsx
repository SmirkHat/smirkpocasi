import { useEffect, useState } from 'react'
import { TileLayer, useMap } from 'react-leaflet'
import { BASEMAP_MAX_ZOOM } from '../utils/basemap'
import { createBasemap } from '../utils/basemapPainter'

const STREETS_MAX_NATIVE_ZOOM = 19

/** The ground of every map: our own drawing from far away, grey streets of OpenStreetMap close up or when ours is missing. */
export function Basemap({ maxZoom, hasDots = false, onStreets }: {
  maxZoom: number
  /** Stations on the map: the names of towns then stand above them. */
  hasDots?: boolean
  /** Whether the streets are what is shown, for a page with no room to credit both. */
  onStreets?: (areShown: boolean) => void
}) {
  const map = useMap()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (failed) return undefined
    const basemap = createBasemap(map, () => setFailed(true), { hasDots })
    return () => basemap.remove()
  }, [failed, hasDots, map])

  useEffect(() => {
    if (!onStreets) return undefined
    const report = () => onStreets(failed || map.getZoom() > BASEMAP_MAX_ZOOM)
    report()
    map.on('zoomend', report)
    return () => void map.off('zoomend', report)
  }, [failed, map, onStreets])

  return (
    <TileLayer
      key={String(failed)}
      className="street-tiles"
      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      minZoom={failed ? 0 : BASEMAP_MAX_ZOOM + 1}
      maxNativeZoom={STREETS_MAX_NATIVE_ZOOM}
      maxZoom={maxZoom}
    />
  )
}

export const STREETS_CREDIT = { href: 'https://www.openstreetmap.org/copyright', text: '© OpenStreetMap' }
export const BASEMAP_CREDIT = { href: 'https://www.geonames.org/', text: 'Mapa GeoNames' }
export const MAP_CREDITS = [STREETS_CREDIT, BASEMAP_CREDIT]
