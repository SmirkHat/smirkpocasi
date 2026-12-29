import { useMemo, useState, type ComponentProps } from 'react'
import { IconAlertTriangleFilled, IconDropletsFilled, IconMapPinFilled, IconRefresh } from '@/components/ui/icons'
import { Alert, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { AppPage, PageHeader } from '../components/AppChrome'
import { LazyPart } from '../components/LazyPart'
import MarinePanel from '../components/MarinePanel'
import RiverStations, { StationRow } from '../components/RiverStations'
import { EmptyNote } from '../components/StatusScreen'
import { icons } from '../components/WeatherIcons'
import { useHydro } from '../hooks/useHydro'
import { useMarine } from '../hooks/useMarine'
import { useNearViewport } from '../hooks/useNearViewport'
import { useNow } from '../hooks/useNow'
import { useUiStore } from '../store/uiStore'
import { useWeatherStore } from '../store/weatherStore'
import { formatPlaceName } from '../utils/formatters'
import { forecastNotice } from '../utils/riverForecast'
import { oldRiverText, oldRiverTime, rankStations, waterNotice, type RiverStation, type WaterNotice } from '../utils/riverStations'
import { keepTogether } from '../utils/typography'
import { nearestDistanceKm, resolveWaterPriority, riverStationDistance, type WaterPriorityMode } from '../utils/waterPriority'

const HOUR_MS = 60 * 60 * 1000
const loadHydroMap = () => import('../components/HydroMap')

const LEVELS = [
  { surface: 'bg-level-1/12', ink: 'text-level-1' },
  { surface: 'bg-level-2/14', ink: 'text-level-2' },
  { surface: 'bg-level-3/18', ink: 'text-level-3' },
]
/** A forecast is no level in force yet, so it wears the colour of water. */
const EXPECTED = { surface: 'bg-info/12', ink: 'text-info' }

/** Loud only when a river nearby is dangerous or may soon be. */
function LoudNotice({ notice, forecast }: { notice: WaterNotice | null; forecast: string | null }) {
  const danger = notice && notice.state !== 'calm' ? notice : null
  if (!danger && !forecast) return null
  const { surface, ink } = danger ? LEVELS[danger.level - 1] : EXPECTED
  const Icon = danger ? IconAlertTriangleFilled : IconDropletsFilled
  const [title, ...rivers] = danger ? keepTogether(danger.text).split(': ') : []

  return (
    <div role="status" className={cn('motion-fade flex items-start gap-3 rounded-2xl px-4 py-3.5', surface)}>
      <Icon className={cn('mt-0.5 size-5 shrink-0', ink)} aria-hidden="true" />
      <div className="min-w-0 text-pretty">
        {danger ? (
          <>
            <p className="font-semibold">{title}</p>
            <p className="mt-0.5 text-sm">{rivers.join(': ').replace(/\.$/, '')}</p>
          </>
        ) : null}
        {forecast ? <p className={danger ? 'mt-2 text-sm' : 'text-sm font-medium'}>{keepTogether(forecast)}</p> : null}
      </div>
    </div>
  )
}

const LEGEND = [
  { label: 'žádný', dot: 'bg-info' },
  { label: '1.', dot: 'bg-level-1' },
  { label: '2.', dot: 'bg-level-2' },
  { label: '3.', dot: 'bg-level-3' },
  { label: 'neznámý', dot: 'bg-muted-foreground' },
]

/** Building the map takes longer than everything else here, and on a phone it lies far below the list. */
function StationMap(props: ComponentProps<typeof import('../components/HydroMap').default>) {
  const [ref, near] = useNearViewport()

  return (
    <div ref={ref} className="isolate overflow-hidden rounded-2xl bg-card">
      <div className="h-80 bg-map sm:h-[28rem]">
        {near ? (
          <LazyPart
            load={loadHydroMap}
            props={props}
            loading={null}
            failure={(retry) => (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground">
                <p>Mapu stanic se nepodařilo načíst.</p>
                <Button type="button" variant="secondary" size="sm" onClick={retry}>
                  Zkusit znovu
                </Button>
              </div>
            )}
          />
        ) : null}
      </div>
      <div className="px-4 py-3 text-sm text-muted-foreground sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <p id="barvy-stanic">Povodňový stupeň</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-labelledby="barvy-stanic">
            {LEGEND.map(({ label, dot }) => (
              <li key={label} className="flex items-center gap-1.5">
                <span className={cn('size-2.5 rounded-full', dot)} aria-hidden="true" />
                {label}
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-1.5 hidden text-xs pointer-coarse:block">Mapa se posouvá dvěma prsty.</p>
      </div>
    </div>
  )
}

function Rivers({ location, stations, now, loading, error, attribution }: {
  location: { lat?: number; lon?: number; name?: string } | null
  stations: RiverStation[]
  now: number
  loading: boolean
  error: string | null
  attribution?: string | null
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = selectedId == null ? null : stations.find((station) => String(station.id) === selectedId)

  if (!stations.length) {
    if (loading) return null
    return <EmptyNote title="Stavy řek teď chybí" description={error ? `${error} Další pokus proběhne sám.` : 'V\u00a0okolí není žádná měřicí stanice.'} />
  }

  return (
    <div className="grid items-start gap-3 sm:gap-4 lg:grid-cols-2">
      <RiverStations stations={stations} now={now} attribution={attribution} />
      <div className="flex flex-col gap-3 sm:gap-4 lg:sticky lg:top-18">
        <StationMap location={location} stations={stations} selectedId={selectedId} onSelectStation={(station) => setSelectedId(String(station.id))} />
        {selected ? (
          <ul className="motion-fade rounded-2xl bg-card px-4 sm:px-5" aria-label="Stanice vybraná na mapě">
            <StationRow key={selected.id} station={selected} now={now} startOpen />
          </ul>
        ) : null}
      </div>
    </div>
  )
}

export default function HydroPage() {
  const hydrated = useWeatherStore((state) => state.hydrated)
  const location = useWeatherStore((state) => state.location)
  const openLocationPicker = useUiStore((state) => state.openLocationPicker)
  const [chosenTab, setChosenTab] = useState<WaterPriorityMode | null>(null)
  const readyLocation = hydrated ? location : null
  const hydro = useHydro(readyLocation)
  const marine = useMarine(readyLocation)
  const placeName = formatPlaceName(location?.name) || 'Vybraná poloha'

  const now = useNow()
  const oldSince = oldRiverTime(hydro.data?.updatedAt, hydro.offline, now)
  // Forecasts change by the hour, and the map draws its markers again for every new list.
  const hour = now - (now % HOUR_MS)
  const stations = useMemo(
    () => rankStations(hydro.data?.profiles || [], hydro.data?.mapStations || [], readyLocation, oldSince, hour),
    [hydro.data, readyLocation, oldSince, hour],
  )
  const notice = useMemo(() => waterNotice(stations), [stations])
  const forecast = forecastNotice(stations, now)
  const isWaiting = hydro.available && hydro.loading && !stations.length
  const quietLine = isWaiting ? 'Načítají se stavy řek v\u00a0okolí…' : notice?.state === 'calm' ? keepTogether(notice.text) : null

  const hasSeas = Boolean(marine.data?.spots?.length)
  // While loading, keep a stable preference from whatever is already known.
  const priority =
    resolveWaterPriority({
      nearestRiverKm: nearestDistanceKm(stations.map(riverStationDistance)),
      nearestSeaKm: nearestDistanceKm([marine.data?.nearest?.distanceKm, ...(marine.data?.spots || []).map((spot) => spot.distanceKm)]),
      hasRivers: stations.length > 0,
      hasSeas,
    }) ?? (hydro.available ? 'rivers' : 'seas')
  const tab = chosenTab ?? priority

  return (
    <AppPage>
      <PageHeader
        title="Voda"
        actions={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            // The title has priority over a name like "Brandýs nad Labem-Stará Boleslav".
            className="max-w-[55vw] sm:max-w-sm"
            onClick={openLocationPicker}
            aria-haspopup="dialog"
            aria-label={`Změnit místo: ${placeName}`}
          >
            <IconMapPinFilled aria-hidden="true" />
            <span className="truncate">{placeName}</span>
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={(value) => setChosenTab(value as WaterPriorityMode)} className="gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <TabsList aria-label="Řeky nebo moře" className="w-full sm:w-fit">
            <TabsTab className="h-10" value="rivers">Řeky</TabsTab>
            <TabsTab className="h-10" value="seas">Moře</TabsTab>
          </TabsList>
          {/* The answer takes the place of the wait for it, so nothing below moves. */}
          {quietLine ? <p className="text-sm text-pretty text-muted-foreground">{quietLine}</p> : null}
        </div>
        {oldSince && stations.length ? (
          <Alert role="status" variant="warning">
            <IconRefresh stroke={2.25} aria-hidden="true" />
            <AlertTitle className="font-medium">{keepTogether(oldRiverText(oldSince, hydro.offline))}</AlertTitle>
          </Alert>
        ) : null}
        <LoudNotice notice={notice} forecast={forecast} />
        <TabsPanel value="rivers" tabIndex={-1}>
          {hydro.available ? (
            <Rivers
              location={location}
              stations={stations}
              now={now}
              loading={hydro.loading}
              error={hydro.error}
              attribution={hydro.data?.attribution}
            />
          ) : (
            <EmptyNote
              Icon={icons.fog}
              face
              title="Stavy řek tu nejsou k&nbsp;dispozici"
              description="Zdroje pokrývají Česko, Slovensko, Německo, Polsko, Švýcarsko, Francii, Velkou Británii, Irsko, USA a&nbsp;Kanadu."
            />
          )}
        </TabsPanel>
        <TabsPanel value="seas" tabIndex={-1}>
          <MarinePanel data={marine.data} loading={marine.loading} error={marine.error} />
        </TabsPanel>
      </Tabs>
    </AppPage>
  )
}
