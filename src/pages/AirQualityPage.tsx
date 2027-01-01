import { useMemo, useState } from 'react'
import { CircleMarker, MapContainer, TileLayer, Tooltip, ZoomControl, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { AppPage, PageHeader } from '@/components/AppChrome'
import { Basemap, MAP_CREDITS } from '@/components/Basemap'
import { PlaceButton } from '@/components/PlaceButton'
import { Button } from '@/components/ui/button'
import { IconChevronDownFilled, IconExternalLinkFilled } from '@/components/ui/icons'
import { useAirMap, type AirStation } from '@/hooks/useAirMap'
import { apiUrl } from '@/lib/apiBase'
import { cn } from '@/lib/utils'
import { useWeatherStore } from '@/store/weatherStore'
import { AIR_CLASSES, countByClass, stationsByDistance } from '@/utils/airStations'
import { formatClock, formatDecimal } from '@/utils/formatters'

const CZECHIA: [[number, number], [number, number]] = [[48.5, 12.05], [51.06, 18.86]]
const MAP_MAX_ZOOM = 16
/** Further away than this a station says nothing about the air of the place. */
const MAX_STATION_KM = 80
const UNKNOWN = { color: '#a1a1aa', name: 'Neúplná data' }
const US_AQI = [
  ['0–50', '#009966', 'dobrá'], ['51–100', '#ffde33', 'mírné znečištění'],
  ['101–150', '#ff9933', 'nezdravá pro citlivé osoby'], ['151–200', '#cc0033', 'nezdravá'],
  ['201–300', '#660099', 'velmi nezdravá'], ['301+', '#7e0023', 'nebezpečná'],
]
const POLLUTANTS = [['pm25', 'PM', '2,5'], ['pm10', 'PM', '10'], ['no2', 'NO', '2'], ['o3', 'O', '3'], ['so2', 'SO', '2']] as const
const LINK = 'underline underline-offset-2 hover:text-foreground'

const classOf = (station: AirStation) => AIR_CLASSES.find(({ level }) => level === station.indexLevel)

/** The answer to why somebody opened the page: how the air is here. */
function Verdict({ station, km, stations, onSelect }: {
  station: AirStation
  km: number
  stations: AirStation[]
  onSelect: (code: string) => void
}) {
  const step = AIR_CLASSES.findIndex(({ level }) => level === station.indexLevel)
  const { color, name } = AIR_CLASSES[step] ?? UNKNOWN
  const values = POLLUTANTS.filter(([key]) => station[key] != null)
  return (
    <section aria-label="Ovzduší v místě" className="rounded-2xl bg-card p-4 sm:p-5">
      <div aria-live="polite">
        <p className="text-[1.75rem] leading-tight font-bold tracking-tight text-balance sm:text-4xl" style={{ color }}>{name}</p>
        <div className="mt-3 flex gap-1" aria-hidden="true">
          {AIR_CLASSES.map((entry, index) => (
            <span key={entry.level} className={cn('h-1.5 grow rounded-full', index === step ? '' : 'bg-foreground/10')} style={index === step ? { background: entry.color } : undefined} />
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-sm text-muted-foreground">
        <label className="relative -ml-2 flex min-h-11 max-w-full items-center rounded-lg hover:bg-foreground/7">
          <span className="sr-only">Měřicí stanice ČHMÚ</span>
          <select className="max-w-full appearance-none truncate [field-sizing:content] rounded-lg py-2 pr-8 pl-2 font-medium text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            value={station.code} onChange={(event) => onSelect(event.target.value)}>
            {stations.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
          </select>
          <IconChevronDownFilled className="pointer-events-none absolute right-2 size-4" aria-hidden="true" />
        </label>
        <span className="tabular-nums">{km < 1 ? 'do 1 km' : `${Math.round(km)} km daleko`} · měřeno od {formatClock(station.updatedAt, 'Europe/Prague')}</span>
      </div>
      {values.length ? (
        <dl className="mt-2 grid grid-cols-3 gap-x-4 gap-y-3 border-t border-border pt-3.5 sm:flex sm:gap-x-10">
          {values.map(([key, symbol, index]) => (
            <div key={key}>
              <dt className="text-sm text-muted-foreground">{symbol}<sub className="text-[0.7em] leading-none">{index}</sub></dt>
              <dd className="font-semibold whitespace-nowrap tabular-nums">{formatDecimal(station[key])} <span className="text-xs font-normal text-muted-foreground">µg/m³</span></dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  )
}

function OverviewButton({ world }: { world: boolean }) {
  const map = useMap()
  return (
    <Button variant="secondary" size="sm" className="absolute top-3 left-3 z-[1000] bg-background font-sans hover:bg-popover"
      onClick={() => world ? map.fitWorld() : map.fitBounds(CZECHIA)}>
      {world ? 'Celý svět' : 'Celé Česko'}
    </Button>
  )
}

/** The names of the colours, with how many stations have each. */
function Legend({ stations, world }: { stations: AirStation[]; world: boolean }) {
  const rows = world
    ? US_AQI.map(([range, color, name]) => ({ key: range, color, text: `${range} ${name}`, count: null }))
    : [...countByClass(stations).map(({ level, color, name, count }) => ({ key: level, color, text: `${name} (${level})`, count })),
        { key: 'unknown', color: UNKNOWN.color, text: UNKNOWN.name, count: stations.filter((station) => !classOf(station)).length }]
  return (
    <ul className="grid gap-x-8 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {rows.map(({ key, color, text, count }) => (
        <li key={key} className={cn('flex items-center gap-2', count === 0 && 'text-muted-foreground')}>
          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
          <span className="min-w-0 flex-1">{text}</span>
          {count === null ? null : <span className="font-medium tabular-nums">{count}<span className="sr-only"> stanic</span></span>}
        </li>
      ))}
    </ul>
  )
}

function Status({ children }: { children: React.ReactNode }) {
  return <div role="status" className="flex min-h-58 flex-wrap items-center gap-3 rounded-2xl bg-card p-4 sm:p-5">{children}</div>
}

export default function AirQualityPage() {
  const { data, loading, error, retry } = useAirMap()
  const location = useWeatherStore((state) => state.location)
  const [globalLayer, setGlobalLayer] = useState(false)
  const [tileError, setTileError] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  // With one finger a map this tall would swallow every attempt to scroll past it.
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches)
  const world = globalLayer && data?.waqi === true
  const stations = useMemo(() => data?.stations ?? [], [data])
  const ranked = useMemo(() => stationsByDistance(stations, location), [stations, location])
  const nearest = ranked[0]
  const shown = ranked.find(({ station }) => station.code === selected) ?? (nearest?.km <= MAX_STATION_KM ? nearest : null)

  return (
    <AppPage>
      <PageHeader title="Ovzduší" actions={<PlaceButton />} />
      <div className="flex flex-col gap-3 sm:gap-4">
        {shown ? (
          <Verdict station={shown.station} km={shown.km} stations={stations} onSelect={setSelected} />
        ) : nearest ? (
          <Status><p>Nejbližší stanice ČHMÚ je {Math.round(nearest.km)} km daleko, o zdejším ovzduší nic neříká.</p></Status>
        ) : (
          <Status>
            {loading ? <p className="text-muted-foreground">Načítají se měření…</p> : (
              <><p>Měření ČHMÚ nejsou dostupná.{error ? ` ${error}` : ''}</p><Button variant="secondary" size="sm" onClick={retry}>Zkusit znovu</Button></>
            )}
          </Status>
        )}

        <section className="isolate overflow-hidden rounded-2xl bg-card" aria-label="Mapa kvality ovzduší">
          <div className="relative">
            <MapContainer key={`${world}-${location.lat}-${location.lon}`} className="!h-[clamp(18rem,46dvh,34rem)]"
              bounds={world ? undefined : CZECHIA}
              center={world ? [location.lat, location.lon] : undefined} zoom={world ? 5 : undefined}
              minZoom={world ? 2 : 5} maxZoom={MAP_MAX_ZOOM} zoomControl={false} scrollWheelZoom={false} dragging={!touch} attributionControl={false}>
              <Basemap hasDots maxZoom={MAP_MAX_ZOOM} />
              <ZoomControl position="topright" zoomInTitle="Přiblížit" zoomOutTitle="Oddálit" />
              <OverviewButton world={world} />
              {world ? (
                <TileLayer url={apiUrl('/api/waqi-tile?z={z}&x={x}&y={y}')} eventHandlers={{ tileerror: () => setTileError(true) }} />
              ) : stations.map((station) => {
                const isShown = shown?.station === station
                return (
                  <CircleMarker key={station.code} center={[station.lat, station.lon]} radius={isShown ? 9 : 6}
                    pathOptions={{ fillColor: (classOf(station) ?? UNKNOWN).color, fillOpacity: 1, color: isShown ? 'var(--foreground)' : 'var(--background)', weight: isShown ? 3 : 1.5 }}
                    eventHandlers={{ click: () => setSelected(station.code) }}>
                    <Tooltip direction="top" offset={[0, -6]} opacity={1}>{station.name}, {(classOf(station) ?? UNKNOWN).name.toLocaleLowerCase('cs-CZ')}</Tooltip>
                  </CircleMarker>
                )
              })}
            </MapContainer>
            <p className="absolute right-2 bottom-2 z-[1000] flex gap-2 rounded-md bg-background px-2 py-1 text-xs text-muted-foreground">
              {MAP_CREDITS.map(({ href, text }) => <a key={href} className={LINK} href={href} rel="noreferrer" target="_blank">{text}</a>)}
            </p>
          </div>
          <div className="flex flex-col gap-3 p-4 sm:p-5">
            <Legend stations={stations} world={world} />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {world ? (
                <>
                  <span>{tileError ? 'Některé části mapy se nepodařilo načíst. ' : ''}Stupnice US AQI se s třídami ČHMÚ nedá přímo porovnat.</span>
                  <a className={LINK} href="https://waqi.info/">World Air Quality Index</a>
                  <a className={LINK} href="https://aqicn.org/sources/">Poskytovatelé měření</a>
                </>
              ) : (
                <>
                  <span>Hodinová měření, index ČHMÚ</span>
                  <a className={LINK} href="https://opendata.chmi.cz/air_quality/now/">ČHMÚ OpenData</a>
                  <a className={LINK} href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
                </>
              )}
              {touch ? <span>Mapa se posouvá dvěma prsty.</span> : null}
              {data?.waqi ? (
                <Button size="sm" variant="secondary" className="ml-auto" onClick={() => { setTileError(false); setGlobalLayer(!world) }}>
                  {world ? 'Zpět na Česko' : 'Celý svět (WAQI)'}
                </Button>
              ) : data ? (
                <a className={cn(LINK, 'ml-auto inline-flex min-h-9 items-center gap-1')} href="https://waqi.info/" target="_blank" rel="noreferrer">
                  Svět na webu WAQI <IconExternalLinkFilled aria-hidden="true" className="size-3.5" />
                </a>
              ) : null}
            </div>
          </div>
        </section>
      </div>
    </AppPage>
  )
}
