import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, MapContainer, TileLayer, Tooltip, ZoomControl, useMap, useMapEvents } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { BASEMAP } from '../config/basemap'
import { floodFill } from './charts/chartTheme'
import { floodStateText, hasKnownFloodLevel } from '../utils/riverStations'
import { formatHydroName, formatPlaceName } from '../utils/formatters'

const MAP_MAX_ZOOM = 18
const FINGER_RADIUS_PX = 22

function Recenter({ center, zoom, bounds }) {
  const map = useMap()

  useEffect(() => {
    const [lat, lon] = center || []
    if (bounds?.length >= 2) map.fitBounds(bounds, { padding: [12, 12], maxZoom: 10 })
    else if (Number.isFinite(lat) && Number.isFinite(lon)) map.setView([lat, lon], zoom, { animate: false })

    // Leaving the tab removes the map before the next frame, and measuring a removed map throws.
    const frame = window.requestAnimationFrame(() => {
      if (map.getContainer().isConnected) map.invalidateSize()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [bounds, center, map, zoom])

  return null
}

/** Filled with the colour of the temperature, which can be the blue of a calm river, so its wide dark ring tells it apart. */
function LocationMarker({ position, label }) {
  if (!Number.isFinite(position?.[0]) || !Number.isFinite(position?.[1])) return null

  return (
    <CircleMarker
      center={position}
      className="fill-primary stroke-background"
      pathOptions={{ weight: 3, fillOpacity: 1 }}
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

const STATE_COLORS = { levels: ['var(--level-1)', 'var(--level-2)', 'var(--level-3)'], info: 'var(--info)', muted: 'var(--muted-foreground)' }

function markerStyle(station, selected) {
  const flooded = station.floodLevel > 0
  const known = hasKnownFloodLevel(station)
  return {
    // Two hundred dots touch each other. The dark edge keeps them apart, the white one marks the chosen one.
    color: selected ? 'var(--foreground)' : 'var(--background)',
    weight: selected ? 3 : 1,
    // Colour means the flood state and nothing else. It used to mark countries too, so Germany looked flooded.
    fillColor: floodFill(known ? station.floodLevel : null, STATE_COLORS),
    fillOpacity: 1,
    radius: selected ? 9 : flooded ? 8 : known ? 5 : 4,
  }
}

function StationMarker({ station, selected, onSelect }) {
  const marker = useRef(null)
  const style = markerStyle(station, selected)

  useEffect(() => {
    if (selected) marker.current?.bringToFront()
  }, [selected])

  return (
    <CircleMarker
      ref={marker}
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

/** A dot is smaller than a fingertip, so a tap next to one means the nearest. */
function NearestStationTap({ stations, onSelect }) {
  const map = useMapEvents({
    click: ({ containerPoint }) => {
      const distanceTo = (station) => map.latLngToContainerPoint([station.lat, station.lon]).distanceTo(containerPoint)
      const [nearest] = stations.map((station) => ({ station, distance: distanceTo(station) })).sort((a, b) => a.distance - b.distance)
      if (nearest?.distance <= FINGER_RADIUS_PX) onSelect?.(nearest.station)
    },
  })
  return null
}

export default function HydroMap({
  location,
  stations = [],
  selectedId = null,
  onSelectStation = null,
}) {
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
    <div className="relative h-full [&_.leaflet-container]:!absolute [&_.leaflet-container]:!inset-0 [&_.leaflet-container]:!h-full">
      <MapContainer
        center={center}
        zoom={6}
        maxZoom={MAP_MAX_ZOOM}
        dragging={!touch}
        scrollWheelZoom={false}
        zoomControl={false}
        attributionControl={false}
        className="leaflet-map bg-map"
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
            selected={selectedId != null && String(selectedId) === String(station.id)}
            onSelect={onSelectStation}
          />
        ))}
        <LocationMarker position={center} label={formatPlaceName(location?.name) || location?.name} />
        {touch ? <NearestStationTap stations={markers} onSelect={onSelectStation} /> : null}
      </MapContainer>
      <div className="absolute right-2 bottom-2 z-5 flex gap-2 rounded-md bg-background px-2 py-1 text-xs text-muted-foreground">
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
  )
}
