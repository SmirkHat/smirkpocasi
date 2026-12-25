import { useMemo, useState, type ComponentProps } from 'react'
import { HiExclamationTriangle } from 'react-icons/hi2'
import { MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { AppPage, PageHeader } from '../components/AppChrome'
import { LazyPart } from '../components/LazyPart'
import RiverStations, { RiverStationsSkeleton, StationRow } from '../components/RiverStations'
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
import { nearestDistanceKm, resolveWaterPriority, riverStationDistance, type WaterPriorityMode } from '../utils/waterPriority'

/** Brings the chart library along, the largest script of the app; the rivers do not wait for it. */
const loadMarinePanel = () => import('../components/MarinePanel')

const HOUR_MS = 60 * 60 * 1000
const loadHydroMap = () => import('../components/HydroMap')

const MAP_SKELETON = <Skeleton className="h-80 w-full rounded-md sm:h-[28rem]" />

const LEVEL_BOXES = ['border-level-1/40 bg-level-1/7', 'border-level-2/60 bg-level-2/10', 'border-level-3/70 bg-level-3/12']
const LEVEL_TEXTS = ['text-level-1', 'text-level-2', 'text-level-3']

/** Loud only when a river nearby is dangerous; otherwise one quiet line. */
function Notice({ notice }: { notice: WaterNotice }) {
  if (notice.state === 'calm') return <p className="text-sm text-muted-foreground">{notice.text}</p>
  return (
    <p
      role="status"
      className={cn(
        'flex items-start gap-2.5 rounded-xl border px-3.5 py-3 font-medium',
        LEVEL_BOXES[notice.level - 1],
      )}
    >
      <HiExclamationTriangle className={cn('mt-0.5 size-5 shrink-0', LEVEL_TEXTS[notice.level - 1])} aria-hidden="true" />
      {notice.text}
    </p>
  )
}

/** Building the map takes longer than everything else here, and on a phone it lies far below the list. */
function StationMap(props: ComponentProps<typeof import('../components/HydroMap').default>) {
  const [ref, near] = useNearViewport()

  return (
    <div ref={ref}>
      {near ? (
        <LazyPart
          load={loadHydroMap}
          props={props}
          loading={MAP_SKELETON}
          failure={(retry) => (
            <div className="flex h-80 flex-col items-center justify-center gap-3 rounded-md bg-muted p-4 text-center text-sm text-muted-foreground sm:h-[28rem]">
              <p>Mapu stanic se nepodařilo načíst.</p>
              <Button type="button" variant="outline" size="sm" onClick={retry}>
                Zkusit znovu
              </Button>
            </div>
          )}
        />
      ) : (
        MAP_SKELETON
      )}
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
    if (loading) return <RiverStationsSkeleton />
    return (
      <Empty className="py-10">
        <EmptyHeader>
          <icons.unknown className="mb-2 size-24" aria-hidden="true" />
          <EmptyTitle>Stavy řek teď chybí</EmptyTitle>
          <EmptyDescription>{error ? `${error} Další pokus proběhne sám.` : 'V okolí není žádná měřicí stanice.'}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <RiverStations stations={stations} now={now} attribution={attribution} />
      <div className="lg:sticky lg:top-18">
        <StationMap location={location} stations={stations} selectedId={selectedId} onSelectStation={(station) => setSelectedId(String(station.id))} />
        {selected ? (
          <ul className="mt-3 rounded-2xl border border-border/55 bg-card px-4" aria-label="Stanice vybraná na mapě">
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
        backTo="/"
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            // The title has priority over a name like "Brandýs nad Labem-Stará Boleslav".
            className="max-w-[55vw] sm:max-w-sm"
            onClick={openLocationPicker}
            aria-haspopup="dialog"
            aria-label={`Změnit místo: ${placeName}`}
          >
            <MapPin aria-hidden="true" />
            <span className="truncate">{placeName}</span>
          </Button>
        }
      />

      {oldSince && stations.length ? (
        <p role="status" className="mb-3 text-sm font-medium text-warning-foreground">{oldRiverText(oldSince, hydro.offline)}</p>
      ) : null}
      {notice ? <Notice notice={notice} /> : hydro.loading ? <Skeleton className="h-5 w-56" /> : null}
      {forecast ? <p className="mt-2 text-sm font-medium">{forecast}</p> : null}

      <Tabs value={tab} onValueChange={(value) => setChosenTab(value as WaterPriorityMode)} className="mt-3 gap-4">
        <TabsList aria-label="Řeky nebo moře" className="w-full sm:w-fit">
          <TabsTab className="h-10" value="rivers">Řeky</TabsTab>
          <TabsTab className="h-10" value="seas">Moře</TabsTab>
        </TabsList>
        <TabsPanel value="rivers">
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
            <Empty className="py-10">
              <EmptyHeader>
                <icons.fog face className="mb-2 size-24" aria-hidden="true" />
                <EmptyTitle>Stavy řek tu nejsou k dispozici</EmptyTitle>
                <EmptyDescription>
                  Zdroje pokrývají Česko, Slovensko, Německo, Polsko, Švýcarsko, Francii, Velkou Británii, Irsko, USA a Kanadu.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </TabsPanel>
        <TabsPanel value="seas">
          <LazyPart
            load={loadMarinePanel}
            props={{ data: marine.data, loading: marine.loading, error: marine.error }}
            loading={<Skeleton className="h-48 w-full rounded-2xl" />}
            failure={(retry) => (
              <div className="flex flex-col items-center gap-3 py-8 text-sm text-muted-foreground">
                <p>Teplotu moře se nepodařilo načíst.</p>
                <Button type="button" variant="outline" size="sm" onClick={retry}>
                  Zkusit znovu
                </Button>
              </div>
            )}
          />
        </TabsPanel>
      </Tabs>
    </AppPage>
  )
}
