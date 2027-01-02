import type { ReactNode } from 'react'
import { useEffect, useMemo } from 'react'
import { IconArrowsMaximize } from '@/components/ui/icons'
import { Link } from '@tanstack/react-router'
import earlyPageScript from 'virtual:early-page'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { AppPage, PAGE_CLASS } from '../components/AppChrome'
import CurrentDetails from '../components/CurrentDetails'
import { DataUpdateFooter } from '../components/DataUpdateFooter'
import ForecastExplorer from '../components/ForecastExplorer'
import { HomeTop } from '../components/HomeTop'
import { InstallPrompt } from '../components/InstallPrompt'
import { LazyPart } from '../components/LazyPart'
import NerdZone from '../components/NerdZone'
import NowcastBar from '../components/NowcastBar'
import VodaPreview from '../components/VodaPreview'
import { YesterdayLine } from '../components/YesterdayLine'
import { COLUMN_CLASS, HOME_GRID_CLASS } from '../components/homeLayout'
import { EARLY_PAGE_ID } from '../early/earlyPageId'
import { useHomeBundle } from '../hooks/useHomeBundle'
import { useNearViewport } from '../hooks/useNearViewport'
import { useNow } from '../hooks/useNow'
import { useHeroSky } from '../hooks/useHeroSky'
import { useShowFieldSources, useShowHourlyCalculations } from '../hooks/useShowFieldSources'
import { useSkyColors } from '../hooks/useSkyColors'
import { useUiStore } from '../store/uiStore'
import { useWeatherStore } from '../store/weatherStore'
import { loadBasemap } from '../utils/basemap'
import { dayRainTotal } from '../utils/dayOutlook'
import { fallenInLastHours } from '../utils/fallenRain'
import { formatClock } from '../utils/formatters'
import { seenSky } from '../utils/heroSky'
import { homeView } from '../utils/homeView'
import { measuredNote } from '../utils/measuredNote'
import { whenIdle } from '../utils/whenIdle'

const loadRadarMap = () => import('../components/RadarMap')

/** The size of the map with the player and the two lines of credits under it, so that nothing moves when they come. */
const MAP_CLASS = 'mb-14 box-content! aspect-[6/5] rounded-lg bg-map pb-19 sm:mb-12 sm:aspect-[3/2] lg:aspect-square'

function RadarCard({ location, children }: { location: { lat?: number; lon?: number; name?: string }; children?: ReactNode }) {
  const [ref, near] = useNearViewport()

  return (
    <Card ref={ref}>
      <CardHeader>
        <CardTitle render={<h2 />}>Radar</CardTitle>
        <CardAction>
          <Button render={<Link to="/radar" />} variant="secondary" size="sm" className="-my-1.5">
            <IconArrowsMaximize stroke={2.25} aria-hidden="true" />
            Otevřít
          </Button>
        </CardAction>
      </CardHeader>
      <CardPanel>
        {near ? (
          <LazyPart
            load={loadRadarMap}
            props={{ location }}
            loading={<div className={MAP_CLASS} />}
            failure={(retry) => (
              <div className={cn(MAP_CLASS, 'flex flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground')}>
                <p>Radar se nepodařilo načíst.</p>
                <Button type="button" variant="outline" size="sm" onClick={retry}>
                  Zkusit znovu
                </Button>
              </div>
            )}
          />
        ) : (
          <div className={MAP_CLASS} />
        )}
        {children}
      </CardPanel>
    </Card>
  )
}

function Weather({ location }: { location: any }) {
  const { enabled: showFieldSources, setEnabled: setShowFieldSources } = useShowFieldSources()
  const { enabled: showHourlyCalculations, setEnabled: setShowHourlyCalculations } = useShowHourlyCalculations()
  const { stage, error, refresh, ...home } = useHomeBundle(location, { withSources: showHourlyCalculations })
  const now = useNow()
  const locating = useWeatherStore((state) => state.locating)
  const openLocationPicker = useUiStore((state) => state.openLocationPicker)

  // Without a connection the last answer stays, for up to twelve hours, and so it does until a new one comes.
  const isOffline = stage === 'offline'
  const isOutdated = isOffline || stage === 'older'
  const hasAnswer = stage === 'ready' || isOffline
  const sky = useHeroSky(location, !isOutdated && stage !== 'blank' && stage !== 'failed')
  const seen = useMemo(() => seenSky(sky), [sky])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `home` is made anew from the same parts with every render
  const view = useMemo(() => homeView(home, { latitude: Number(location.lat), now, isOutdated, seen }), [home.updatedAt, home.clientMeta, location.lat, now, isOutdated, seen])
  useSkyColors(view.colors, stage === 'failed')

  const { consensus } = home
  const values = consensus.consensus
  const fieldSources = showFieldSources && !isOutdated ? consensus.fieldSources : null
  const measured = values && !isOutdated ? measuredNote(consensus.temperatureMeasurement) : null
  const hasDetails = !view.isBlank && stage !== 'older'
  const hasFailed = stage === 'failed'

  // The page drawn before React had the same buttons. The focus stays where it was, and a tap that came too soon is done.
  useEffect(() => {
    const { focus, tap } = window.__early ?? {}
    if (focus) document.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true })
    if (tap) document.querySelector<HTMLElement>(tap)?.click()
    window.__early = undefined
  }, [])
  useEffect(() => {
    if (!hasAnswer) return
    whenIdle(() => {
      loadRadarMap().catch(() => {})
      loadBasemap().catch(() => {})
    })
  }, [hasAnswer])

  const top = (
    <HomeTop
      sky={sky}
      stage={stage}
      place={location}
      home={home}
      view={view}
      now={now}
      isLocating={locating}
      onPickPlace={openLocationPicker}
      onRetry={refresh}
      error={error}
      temperatureSources={fieldSources?.temperature}
      feelsLikeSources={view.feelsLike == null ? null : fieldSources?.apparentTemperature}
    />
  )
  if (stage === 'blank') return top

  return (
    <>
      {top}
      <div className={HOME_GRID_CLASS}>
        {hasFailed ? null : (
          <div className={COLUMN_CLASS}>
            <section className="order-1 min-w-0" aria-label="Předpověď na týden">
              <ForecastExplorer
                days={view.days}
                now={now}
                timeZone={view.timeZone}
                isEvening={view.isEvening}
                normalMaxima={home.normalMaxima}
                writtenForecast={home.writtenForecast}
                notes={view.notes}
                footer={<YesterdayLine check={home.yesterday} now={now} />}
                seriesNames={view.sourceNames}
                sourceMeta={consensus.sources}
                showCalculations={showHourlyCalculations && hasAnswer && !home.forecast}
              />
            </section>
            <section className="order-3 min-w-0 lg:grow lg:*:h-full" aria-label="Podrobnosti o počasí">
              <CurrentDetails
                title={isOffline ? `Podrobnosti z ${formatClock(home.updatedAt, view.timeZone)}` : undefined}
                weather={hasDetails ? home.weather : null}
                consensusValues={hasDetails ? values : null}
                currentRain={view.currentRain}
                rainToday={hasDetails ? dayRainTotal(view.days[0], now) : null}
                rainLastDay={fallenInLastHours(home.fallenRain, now)}
                aqi={hasDetails ? home.aqi : null}
                spaceWeather={hasDetails ? home.spaceWeather : null}
                fieldSources={fieldSources}
                sunrise={view.sunrise}
                sunset={view.sunset}
                timeZone={view.timeZone}
                now={now}
              />
            </section>
          </div>
        )}
        <div className={COLUMN_CLASS}>
          <section className="order-2 min-w-0" aria-label="Radar">
            <RadarCard location={location}>
              <NowcastBar steps={view.nowcast} source="radar ČHMÚ a modely" now={now} isRaining={view.outlook != null && (view.outlook.nowMmPerHour !== null || view.outlook.maybeNow !== null)} timeZone={view.timeZone} />
            </RadarCard>
          </section>
          <section className="order-4 min-w-0" aria-label="Voda">
            <VodaPreview location={location} now={now} isAllowed={hasAnswer || hasFailed || stage === 'rough'} />
          </section>
        </div>
      </div>

      <div className={cn(PAGE_CLASS, 'max-sm:px-3')}>
        {hasAnswer ? (
          <div className="motion-rise mt-3 sm:mt-4">
            <NerdZone
              location={location}
              consensus={consensus}
              updatedAt={home.weather ? home.updatedAt : null}
              offline={isOffline}
              clientMeta={home.clientMeta}
              showFieldSources={showFieldSources}
              onShowFieldSourcesChange={setShowFieldSources}
              showHourlyCalculations={showHourlyCalculations}
              onShowHourlyCalculationsChange={setShowHourlyCalculations}
              fieldSourcesError={showHourlyCalculations && home.forecast ? error : null}
              timeZone={view.timeZone}
              now={now}
            />
          </div>
        ) : null}
        <DataUpdateFooter updatedAt={hasAnswer ? home.updatedAt : null} offline={isOffline} now={now} measured={measured} isEstimate={stage === 'first' || stage === 'rough'} className="mb-2" />
        <InstallPrompt />
      </div>
    </>
  )
}

/**
 * The first screen until the place is known here, which on a first visit means found. Its script stands right behind
 * it, so it is filled before the browser paints for the first time. React writes both empty into the HTML and leaves
 * alone what it finds in them.
 */
function EarlyPage() {
  return (
    <>
      <div id={EARLY_PAGE_ID} dangerouslySetInnerHTML={{ __html: '' }} suppressHydrationWarning />
      <script dangerouslySetInnerHTML={{ __html: earlyPageScript }} suppressHydrationWarning />
    </>
  )
}

export default function HomePage() {
  const hydrated = useWeatherStore((state) => state.hydrated)
  const location = useWeatherStore((state) => state.location)
  return <AppPage edgeToEdge>{hydrated ? <Weather location={location} /> : <EarlyPage />}</AppPage>
}
