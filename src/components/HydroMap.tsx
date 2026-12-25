import { useEffect, useMemo, useState } from 'react'
import { CircleMarker, MapContainer, TileLayer, Tooltip, ZoomControl, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { cn } from '@/lib/utils'
import { BASEMAP } from '../config/basemap'
import { floodFill, useChartTheme } from './charts/chartTheme'
import { floodStateText, hasKnownFloodLevel } from '../utils/riverStations'
import { formatHydroName, formatPlaceName } from '../utils/formatters'

const MAP_MAX_ZOOM = 18

function Recenter({ center, zoom, bounds }) {
  const map = useMap()

  useEffect(() => {
    const [lat, lon] = center || []
    if (bounds?.length >= 2) map.fitBounds(bounds, { padding: [24, 28], maxZoom: 10 })
    else if (Number.isFinite(lat) && Number.isFinite(lon)) map.setView([lat, lon], zoom, { animate: false })

    // Leaving the tab removes the map before the next frame, and measuring a removed map throws.
    const frame = window.requestAnimationFrame(() => {
      if (map.getContainer().isConnected) map.invalidateSize()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [bounds, center, map, zoom])

  return null
}

function LocationMarker({ position, label, color }) {
  if (!Number.isFinite(position?.[0]) || !Number.isFinite(position?.[1])) return null

  return (
    <CircleMarker
      center={position}
      pathOptions={{ color: '#ffffff', weight: 2, fillColor: color, fillOpacity: 1 }}
      radius={8}
    >
      {label ? (
        <Tooltip direction="top" offset={[0, -8]} opacity={1}>
          {label}
        </Tooltip>
      ) : null}
    </CircleMarker>
  )
}

function markerStyle(station, theme, selected) {
  const flooded = station.floodLevel > 0
  // Colour means the flood state and nothing else. It used to mark countries too, so Germany looked flooded.
  const state = floodFill(hasKnownFloodLevel(station) ? station.floodLevel : null, theme)
  return {
    color: selected ? '#ffffff' : state,
    weight: selected ? 3 : 1.5,
    fillColor: state,
    fillOpacity: flooded ? 0.95 : 0.7,
    radius: selected ? 9 : flooded ? 7 : 5,
  }
}

function StateLegend({ theme }) {
  const states = [
    { label: 'pod povodňovým stupněm', color: floodFill(0, theme) },
    { label: '1. stupeň', color: floodFill(1, theme) },
    { label: '2. stupeň', color: floodFill(2, theme) },
    { label: '3. stupeň', color: floodFill(3, theme) },
    { label: 'stupeň neznámý', color: floodFill(null, theme) },
  ]
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label="Barvy stanic">
      {states.map(({ label, color }) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: color }} aria-hidden="true" />
          {label}
        </li>
      ))}
    </ul>
  )
}

function StationMarker({ station, theme, selected, onSelect }) {
  const style = markerStyle(station, theme, selected)

  return (
    <CircleMarker
      center={[station.lat, station.lon]}
      pathOptions={style}
      radius={style.radius}
      eventHandlers={{
        // The list next to the map has the same stations with names. Here each would be one more nameless stop for Tab.
        add: (event) => event.target.getElement()?.setAttribute('tabindex', '-1'),
        click: (event) => {
          event.originalEvent?.stopPropagation?.()
          onSelect?.(station)
        },
      }}
    >
      <Tooltip direction="top" offset={[0, -6]} opacity={1}>
        <div className="text-xs">
          <div className="font-semibold">{formatHydroName(station.name)}</div>
          <div className="text-muted-foreground">
            {formatHydroName(station.river)}
            {station.height != null ? `, ${Math.round(station.height)} cm` : ''}, {floodStateText(station)}
          </div>
        </div>
      </Tooltip>
    </CircleMarker>
  )
}

export default function HydroMap({
  location,
  stations = [],
  selectedId = null,
  onSelectStation = null,
  className = undefined,
}) {
  const theme = useChartTheme()
  // With one finger a map this tall would swallow every attempt to scroll past it.
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches)
  const center = useMemo((): [number, number] => {
    const lat = Number(location?.lat)
    const lon = Number(location?.lon)
    if (Number.isFinite(lat) && Number.isFinite(lon)) return [lat, lon]
    return [49.8, 15.5]
  }, [location?.lat, location?.lon])

  const markers = useMemo(
    () =>
      (stations || []).filter(
        (s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon)),
      ),
    [stations],
  )

  // Drawn last, so on top: a flooded station must not hide under its calm neighbours.
  const orderedMarkers = useMemo(
    () => [...markers].sort((a, b) => (a.floodLevel ?? 0) - (b.floodLevel ?? 0)),
    [markers],
  )

  const bounds = useMemo(() => {
    if (markers.length < 2) return null
    return markers.map((s) => [s.lat, s.lon])
  }, [markers])

  return (
    <div>
      <div
        className={cn(
          'relative h-80 overflow-hidden bg-[#0b0f14] sm:rounded-2xl sm:h-[28rem]',
          '[&_.leaflet-container]:!absolute [&_.leaflet-container]:!inset-0 [&_.leaflet-container]:!h-full [&_.leaflet-container]:!min-h-0 [&_.leaflet-container]:!w-full',
          className,
        )}
      >
        <MapContainer
          center={center}
          zoom={6}
          maxZoom={MAP_MAX_ZOOM}
          dragging={!touch}
          scrollWheelZoom={false}
          zoomControl={false}
          attributionControl={false}
          className="leaflet-map bg-[#0b0f14]"
        >
          <Recenter center={center} zoom={6} bounds={bounds} />
          <ZoomControl position="topright" zoomInTitle="Přiblížit" zoomOutTitle="Oddálit" />
          <TileLayer
            className={BASEMAP.className}
            url={BASEMAP.hydroUrl}
            subdomains={BASEMAP.subdomains}
            maxNativeZoom={BASEMAP.maxNativeZoom}
            maxZoom={MAP_MAX_ZOOM}
          />
          {orderedMarkers.map((station) => (
            <StationMarker
              key={station.id}
              station={station}
              theme={theme}
              selected={selectedId != null && String(selectedId) === String(station.id)}
              onSelect={onSelectStation}
            />
          ))}
          <LocationMarker
            position={center}
            color={theme.primary}
            label={formatPlaceName(location?.name) || location?.name}
          />
        </MapContainer>
        <div className="absolute right-2 bottom-2 z-5 flex gap-2 rounded-md bg-background px-1.5 py-1 text-xs text-muted-foreground">
          <a className="underline underline-offset-2" href="https://www.openstreetmap.org/copyright" rel="noreferrer" target="_blank">
            © OpenStreetMap
          </a>
          {BASEMAP.isCarto ? (
            <a className="underline underline-offset-2" href="https://carto.com/attributions" rel="noreferrer" target="_blank">
              © CARTO
            </a>
          ) : null}
        </div>
      </div>
      <StateLegend theme={theme} />
      {touch ? <p className="mt-1 text-sm text-muted-foreground">Mapa se posouvá dvěma prsty.</p> : null}
    </div>
  )
}
