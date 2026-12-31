import { useRef, useState } from 'react'
import { latLng, type Map as LeafletMap } from 'leaflet'
import { CircleMarker, MapContainer, TileLayer, Tooltip, ZoomControl, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { AppPage, PageHeader } from '@/components/AppChrome'
import { Button } from '@/components/ui/button'
import { IconExternalLinkFilled } from '@/components/ui/icons'
import { BASEMAP } from '@/config/basemap'
import { useAirMap, type AirStation } from '@/hooks/useAirMap'
import { apiUrl } from '@/lib/apiBase'
import { useWeatherStore } from '@/store/weatherStore'
import { formatDecimal, formatTime } from '@/utils/formatters'

const CZECHIA: [[number, number], [number, number]] = [[48.5, 12.05], [51.06, 18.86]]
const CHMI = [
  ['1A', '#4ade80', 'Velmi dobrá až dobrá'], ['1B', '#a3e635', 'Velmi dobrá až dobrá'],
  ['2A', '#fde047', 'Přijatelná'], ['2B', '#fba33b', 'Přijatelná'],
  ['3A', '#fb5252', 'Zhoršená až špatná'], ['3B', '#d879ed', 'Zhoršená až špatná'],
  ['—', '#a1a1aa', 'Neúplná data'],
]
const US_AQI = [
  ['0–50', '#009966', 'Dobrá'], ['51–100', '#ffde33', 'Mírné znečištění'],
  ['101–150', '#ff9933', 'Nezdravá pro citlivé osoby'], ['151–200', '#cc0033', 'Nezdravá'],
  ['201–300', '#660099', 'Velmi nezdravá'], ['301+', '#7e0023', 'Nebezpečná'],
]
const POLLUTANTS = [['pm25', 'PM₂,₅'], ['pm10', 'PM₁₀'], ['no2', 'NO₂'], ['o3', 'O₃'], ['so2', 'SO₂']] as const

function StationDetail({ station, stations, onSelect }: {
  station: AirStation
  stations: AirStation[]
  onSelect: (station: AirStation) => void
}) {
  return (
    <div aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 bg-card px-4 py-3">
      <div className="min-w-0">
        <select aria-label="Měřicí stanice ČHMÚ" className="max-w-full rounded-md bg-card py-1 font-semibold"
          value={station.code} onChange={(event) => onSelect(stations[event.target.selectedIndex])}>
          {stations.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
        </select>
        <p className="text-sm text-muted-foreground">
          {[station.indexLevel, station.label, `od ${formatTime(station.updatedAt, 'Europe/Prague')}`].filter(Boolean).join(' · ')}
        </p>
      </div>
      <dl className="flex flex-wrap gap-4 text-sm">
        {POLLUTANTS.map(([key, name]) => station[key] == null ? null : (
          <div key={key}>
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="font-medium tabular-nums">{formatDecimal(station[key])} µg/m³</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function OverviewButton({ world }: { world: boolean }) {
  const map = useMap()
  return (
    <Button className="absolute top-3 left-3 z-[1000] bg-background text-foreground hover:bg-card" size="sm"
      onClick={() => world ? map.fitWorld() : map.fitBounds(CZECHIA, { padding: [12, 12] })}>
      {world ? 'Celý svět' : 'Celé Česko'}
    </Button>
  )
}

export default function AirQualityPage() {
  const { data, retry } = useAirMap()
  const location = useWeatherStore((state) => state.location)
  const [globalLayer, setGlobalLayer] = useState(false)
  const [tileError, setTileError] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const map = useRef<LeafletMap>(null)
  const world = globalLayer && data?.waqi === true
  const stations = data?.stations ?? []
  const place = latLng(location.lat, location.lon)
  const distance = (station: AirStation) => place.distanceTo([station.lat, station.lon])
  const current = stations.find((s) => s.code === selected) ??
    stations.reduce<AirStation | null>((best, s) => !best || distance(s) < distance(best) ? s : best, null)

  return (
    <AppPage>
      <PageHeader title="Kvalita ovzduší" />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant={world ? 'ghost' : 'secondary'} aria-pressed={!world} onClick={() => setGlobalLayer(false)}>
          Česko · ČHMÚ
        </Button>
        {data?.waqi ? (
          <Button size="sm" variant={world ? 'secondary' : 'ghost'} aria-pressed={world}
            onClick={() => { setTileError(false); setGlobalLayer(true) }}>
            Svět · WAQI
          </Button>
        ) : data ? (
          <a className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-medium hover:bg-foreground/5 focus-visible:outline-ring"
            href="https://waqi.info/" target="_blank" rel="noreferrer" aria-label="Otevřít světovou mapu na webu WAQI">
            Svět · WAQI <IconExternalLinkFilled aria-hidden="true" className="size-3.5" />
          </a>
        ) : null}
        <span className="ml-auto text-sm text-muted-foreground">
          {world ? 'Americká stupnice US AQI' : 'Index kvality ovzduší ČHMÚ'}
        </span>
      </div>
      <section className="isolate overflow-hidden rounded-2xl bg-card" aria-label="Mapa kvality ovzduší">
        <MapContainer ref={map} key={`${world}-${location.lat}-${location.lon}`} className="leaflet-map !h-[clamp(20rem,54dvh,38rem)]"
          bounds={world ? undefined : CZECHIA} boundsOptions={{ padding: [12, 12] }}
          center={world ? [location.lat, location.lon] : undefined} zoom={world ? 5 : undefined}
          minZoom={world ? 1 : 5} maxZoom={16} zoomSnap={0.25} zoomControl={false} scrollWheelZoom={false}>
          <TileLayer className={BASEMAP.className} url={BASEMAP.hydroUrl} subdomains={BASEMAP.subdomains}
            attribution={'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' +
              (BASEMAP.isCarto ? ' © <a href="https://carto.com/attributions">CARTO</a>' : '')} />
          <ZoomControl position="topright" zoomInTitle="Přiblížit" zoomOutTitle="Oddálit" />
          <OverviewButton world={world} />
          {world ? (
            <TileLayer url={apiUrl('/api/waqi-tile?z={z}&x={x}&y={y}')} eventHandlers={{ tileerror: () => setTileError(true) }} />
          ) : stations.map((station) => (
            <CircleMarker key={station.code} center={[station.lat, station.lon]} radius={current === station ? 9 : 6}
              pathOptions={{ fillColor: CHMI.find(([level]) => level === station.indexLevel)?.[1] ?? '#a1a1aa',
                fillOpacity: 1, color: current === station ? '#fff' : '#15171b', weight: 2 }}
              eventHandlers={{ click: () => setSelected(station.code) }}>
              <Tooltip>{station.name} · {station.indexLevel} {station.label}</Tooltip>
            </CircleMarker>
          ))}
        </MapContainer>
        {world ? (
          <p role="status" className="p-4 text-sm">
            {tileError ? 'Některé části mapy WAQI se nepodařilo načíst. ' : null}
            <a className="underline" href="https://waqi.info/">World Air Quality Index</a> ·{' '}
            <a className="underline" href="https://aqicn.org/sources/">Poskytovatelé měření</a>
          </p>
        ) : current ? (
          <StationDetail station={current} stations={stations} onSelect={(station) => {
            setSelected(station.code)
            map.current?.setView([station.lat, station.lon], Math.max(10, map.current.getZoom()))
          }} />
        ) : (
          <div role="status" className="p-4 text-sm">
            {data ? <>Měření ČHMÚ nejsou dostupná. <Button variant="secondary" size="sm" onClick={retry}>Zkusit znovu</Button></> : 'Načítám měření…'}
          </div>
        )}
      </section>
      <ul className="my-4 flex flex-wrap gap-x-4 gap-y-2 text-xs">
        {(world ? US_AQI : CHMI).map(([level, color, label]) => (
          <li key={level} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
            <strong>{level}</strong> {label}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        {world ? 'Hodnoty US AQI nelze přímo porovnávat s třídami ČHMÚ.' : (
          <>Hodinová měření · <a className="underline" href="https://opendata.chmi.cz/air_quality/now/">ČHMÚ OpenData</a> ·{' '}
            <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></>
        )}
      </p>
    </AppPage>
  )
}
