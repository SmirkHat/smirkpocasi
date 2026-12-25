import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { HiArrowsPointingOut } from 'react-icons/hi2'
import { ClientOnly, Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { AppPage } from '../components/AppChrome'
import CurrentDetails, { CurrentDetailsSkeleton } from '../components/CurrentDetails'
import { DataUpdateFooter } from '../components/DataUpdateFooter'
import ForecastExplorer from '../components/ForecastExplorer'
import { ForecastExplorerSkeleton } from '../components/ForecastExplorerSkeleton'
import { LazyPart } from '../components/LazyPart'
import NerdZone from '../components/NerdZone'
import NextHours from '../components/NextHours'
import NowcastBar from '../components/NowcastBar'
import VodaPreview from '../components/VodaPreview'
import WarningBanner from '../components/WarningBanner'
import WeatherHero, {
  CurrentWeather,
  CurrentWeatherSkeleton,
  HeroError,
  HeroPanel,
  HeroPanelSkeleton,
} from '../components/WeatherHero'
import { YesterdayLine } from '../components/YesterdayLine'
import { useAfterPaint } from '../hooks/useAfterPaint'
import { useHomeBundle } from '../hooks/useHomeBundle'
import { useNow } from '../hooks/useNow'
import { usePlaceImage } from '../hooks/usePlaceImage'
import { useShowFieldSources } from '../hooks/useShowFieldSources'
import { useWeatherStore } from '../store/weatherStore'
import { avalancheLine } from '../utils/avalancheLine'
import { exceptionalMaximum } from '../utils/againstNormal'
import { decodeForecast, mergeBundleForecast } from '../utils/compactHome'
import { dayRainTotal, temperatureRange } from '../utils/dayOutlook'
import { applyFallenRain, fallenInLastHours } from '../utils/fallenRain'
import { firstDailyValue } from '../utils/forecast'
import { hourOfDay } from '../utils/formatters'
import { frostHint } from '../utils/frostHint'
import { DEFAULT_TIME_ZONE, daysFromToday } from '../utils/hourlyForecast'
import { inversionLine } from '../utils/inversionLine'
import { measuredNote } from '../utils/measuredNote'
import { applyNowcast } from '../utils/nowcastDays'
import { pickQuietLines } from '../utils/quietLines'
import { rainNowcast } from '../utils/rainNowcast'
import { temperatureChange } from '../utils/temperatureChange'
import { weekendChoice } from '../utils/weekendChoice'
import { riverLine } from '../utils/riverForecast'
import { currentWeatherCode, currentWeatherLabel, rainOutlook, upcomingHours } from '../utils/rainOutlook'
import { getWeatherInfo, isCalmWeather, isNightHour } from '../utils/weatherCodes'
import { snowLine } from '../utils/snowLine'
import { toLocalDayMinutes } from '../utils/weatherMath'
import { whenIdle } from '../utils/whenIdle'

const loadRadarMap = () => import('../components/RadarMap')

const RADAR_PLACEHOLDER = <div className="aspect-square animate-pulse rounded-md bg-[#0b0f14] sm:aspect-[4/3]" />

function photoCredit(image) {
  if (!image) return null
  const credit = String(image.author || image.title || '')
    .replace(/\s+/g, ' ')
    .trim()
  const license = image.license || image.source
  return [credit, license].filter(Boolean).join(' · ')
}

/** True from shortly before the element scrolls into view, so its requests don't compete with the first paint. */
function useNearViewport() {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNear(true)
      },
      { rootMargin: '400px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return [ref, near] as const
}

function WhenNearViewport({ children }: { children: ReactNode }) {
  const [ref, near] = useNearViewport()
  return <div ref={ref} className="h-full min-h-48">{near ? children : null}</div>
}

/** `location` stays null until the weather is on screen: the map must not slow the first numbers down. */
function RadarPreviewCard({ location, children }: { location: { lat?: number; lon?: number; name?: string } | null; children?: ReactNode }) {
  const [ref, near] = useNearViewport()

  return (
    // Beside a week with an opened day it follows the page instead of leaving a hole under itself.
    <Card ref={ref} className="lg:sticky lg:top-18">
      <CardHeader className="px-4 sm:px-6">
        <CardTitle render={<h2 />}>Radar</CardTitle>
        <CardAction>
          <Button render={<Link to="/radar" />} variant="ghost" size="sm" className="-my-2 -mr-2">
            <HiArrowsPointingOut aria-hidden="true" />
            Otevřít
          </Button>
        </CardAction>
      </CardHeader>
      <CardPanel className="px-4 sm:px-6">
        <ClientOnly fallback={RADAR_PLACEHOLDER}>
          {location && near ? (
            <LazyPart
              load={loadRadarMap}
              props={{ location }}
              loading={RADAR_PLACEHOLDER}
              failure={(retry) => (
                <div className="flex aspect-square flex-col items-center justify-center gap-3 rounded-md bg-[#0b0f14] p-4 text-center text-sm text-muted-foreground sm:aspect-[4/3]">
                  <p>Radar se nepodařilo načíst.</p>
                  <Button type="button" variant="outline" size="sm" onClick={retry}>
                    Zkusit znovu
                  </Button>
                </div>
              )}
            />
          ) : (
            RADAR_PLACEHOLDER
          )}
        </ClientOnly>
        {children}
      </CardPanel>
    </Card>
  )
}

export default function HomePage() {
  const hydrated = useWeatherStore((state) => state.hydrated)
  const location = useWeatherStore((state) => state.location)
  // Before hydration the store holds the default city; nothing may load for it.
  const readyLocation = hydrated ? location : null
  const { enabled: showFieldSources, setEnabled: setShowFieldSources } = useShowFieldSources()
  const home = useHomeBundle(readyLocation, { withSources: showFieldSources })
  const placeImage = usePlaceImage(readyLocation)
  const now = useNow()

  const weatherData: any = home.weather
  const current = weatherData?.current
  const daily = weatherData?.daily
  const consensus = home.consensus
  const consensusValues = consensus?.consensus
  const measured = consensusValues ? measuredNote(consensus.temperatureMeasurement) : null
  const fieldSources = showFieldSources ? consensus?.fieldSources : null
  const showPageSkeleton = home.loading && !home.weather
  const nothingLoaded = Boolean(home.error && !home.weather)
  // Once shown, the map stays: a refresh after a longer pause must not reset its zoom and frame.
  const [mapAllowed, setMapAllowed] = useState(false)
  if (!showPageSkeleton && !mapAllowed) setMapAllowed(true)
  // The hero comes first, everything under it one paint later.
  const showDetailsSkeleton = !useAfterPaint(!showPageSkeleton)

  const timeZone = weatherData?.timezone || DEFAULT_TIME_ZONE
  const { days: allDays, sourceNames: forecastSourceNames } = useMemo(
    () =>
      home.forecast
        ? { days: decodeForecast(home.forecast), sourceNames: undefined }
        : mergeBundleForecast({ weather: home.weather, consensus: home.consensus }),
    [home.forecast, home.weather, home.consensus],
  )
  const modelDays = useMemo(() => daysFromToday(allDays, timeZone, now), [allDays, timeZone, now])
  const nowcast = useMemo(
    () => rainNowcast(home.radarRain, modelDays.flatMap((day) => day.hours), now),
    [home.radarRain, modelDays, now],
  )
  const { days: expectedDays, steps } = useMemo(() => applyNowcast(modelDays, nowcast, now), [modelDays, nowcast, now])
  const days = useMemo(() => applyFallenRain(expectedDays, home.fallenRain), [expectedDays, home.fallenRain])
  const hours = useMemo(() => days.flatMap((day) => day.hours), [days])
  // The arrows in the hero belong to the 24 hours drawn right under them, not to a day that may be almost over.
  const range = useMemo(() => temperatureRange(days, upcomingHours(hours, now)), [days, hours, now])
  const outlook = useMemo(
    () => rainOutlook({ steps, currentRain: consensus?.currentRain, now, timeZone }),
    [steps, consensus?.currentRain, now, timeZone],
  )

  const quietLines = pickQuietLines([
    riverLine(home.river, now),
    avalancheLine(home.mountains?.avalanche, now),
    inversionLine(home.mountains?.sun, now, home.warnings),
    snowLine(home.mountains?.snow, now),
    exceptionalMaximum({ days, normalMaxima: home.normalMaxima, now, timeZone }),
    frostHint({ days, now, timeZone, latitude: Number(location?.lat), warnings: home.warnings }),
  ])

  const change = useMemo(
    () => temperatureChange({ days, yesterday: weatherData?.yesterday, now, timeZone }),
    [days, weatherData?.yesterday, now, timeZone],
  )

  const weekend = useMemo(() => weekendChoice({ days, now, timeZone }), [days, now, timeZone])

  // The consensus keeps Prague time, the weather block the time of the place.
  const sunrise = toLocalDayMinutes(firstDailyValue(daily, 'sunrise')) ?? consensusValues?.sunrise ?? null
  const sunset = toLocalDayMinutes(firstDailyValue(daily, 'sunset')) ?? consensusValues?.sunset ?? null
  const weatherCode = currentWeatherCode({
    code: consensusValues?.weatherCode ?? current?.weathercode,
    temperature: consensusValues?.temperature,
    rainState: consensus?.currentRain?.state,
    outlook,
  })
  const temperature = consensusValues?.temperature ?? current?.temperature_2m
  const apparentTemperature = consensusValues?.apparentTemperature ?? current?.apparent_temperature
  const feelsLike = temperature == null || Math.round(apparentTemperature) === Math.round(temperature) ? null : apparentTemperature
  const { label, Icon } = getWeatherInfo(weatherCode, {
    night: isNightHour(hourOfDay(new Date(now), timeZone), sunrise, sunset),
  })
  const info = {
    label: currentWeatherLabel(label, weatherCode, outlook),
    // No smirk without knowing that no warning is in force.
    calm: !home.warnings?.length && !home.warningsMissing && isCalmWeather(weatherCode),
    Icon,
  }

  useEffect(() => {
    if (!showPageSkeleton) whenIdle(() => loadRadarMap().catch(() => {}))
  }, [showPageSkeleton])

  return (
    <AppPage
      hero={
        <>
          <WarningBanner attribution={home.warningsAttribution} warnings={home.warnings} isMissing={home.warningsMissing} now={now} />
          <WeatherHero
            location={readyLocation}
            image={placeImage}
            credit={photoCredit(placeImage)}
            now={now}
            clear={weatherCode != null && weatherCode <= 2}
            state={showPageSkeleton ? 'loading' : nothingLoaded ? 'failed' : 'ready'}
            staleSince={home.offline ? home.updatedAt : null}
            current={
              showPageSkeleton ? (
                <CurrentWeatherSkeleton />
              ) : nothingLoaded ? null : (
                <CurrentWeather
                  info={info}
                  temperature={temperature}
                  feelsLike={feelsLike}
                  tempMax={range.max ?? firstDailyValue(daily, 'temperature_2m_max')}
                  tempMin={range.min ?? firstDailyValue(daily, 'temperature_2m_min')}
                />
              )
            }
          >
            {showPageSkeleton ? (
              <HeroPanelSkeleton />
            ) : nothingLoaded ? (
              <HeroError message={home.error!} onRetry={home.refresh} />
            ) : (
              <HeroPanel
                outlook={outlook}
                quietLines={quietLines}
                temperatureSources={fieldSources?.temperature}
                feelsLikeSources={feelsLike == null ? null : fieldSources?.apparentTemperature}
              >
                <NextHours hours={hours} now={now} timeZone={timeZone} sunrise={sunrise} sunset={sunset} />
              </HeroPanel>
            )}
          </WeatherHero>
        </>
      }
    >
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        {nothingLoaded ? null : (
          <section className="lg:col-span-7 lg:self-stretch lg:*:h-full" aria-label="Předpověď na týden">
            {showDetailsSkeleton ? (
              <ForecastExplorerSkeleton />
            ) : (
              <ForecastExplorer
                days={days}
                now={now}
                timeZone={timeZone}
                normalMaxima={home.normalMaxima}
                writtenForecast={home.writtenForecast}
                notes={[change, weekend]}
                footer={<YesterdayLine check={home.yesterday} now={now} />}
                seriesNames={forecastSourceNames}
                sourceMeta={consensus?.sources}
                showCalculations={showFieldSources && !home.forecast}
              />
            )}
          </section>
        )}

        <section className={cn('lg:self-stretch', nothingLoaded ? 'lg:col-span-6' : 'lg:col-span-5')} aria-label="Radar">
          <RadarPreviewCard location={mapAllowed ? readyLocation : null}>
            <NowcastBar steps={nowcast} source="radar ČHMÚ a modely" now={now} isRaining={outlook != null && (outlook.nowMmPerHour !== null || outlook.maybeNow !== null)} timeZone={timeZone} />
          </RadarPreviewCard>
        </section>

        {nothingLoaded ? null : (
          <section className="lg:col-span-7" aria-label="Aktuální podmínky">
            {showDetailsSkeleton ? (
              <CurrentDetailsSkeleton />
            ) : (
              <CurrentDetails
                weather={home.weather}
                consensusValues={consensusValues}
                currentRain={consensus?.currentRain}
                rainToday={dayRainTotal(days[0], now)}
                rainLastDay={fallenInLastHours(home.fallenRain, now)}
                aqi={home.aqi}
                fieldSources={fieldSources}
                sunrise={sunrise}
                sunset={sunset}
                timeZone={timeZone}
                now={now}
              />
            )}
          </section>
        )}

        <section className={cn('lg:self-stretch', nothingLoaded ? 'lg:col-span-6' : 'lg:col-span-5')} aria-label="Voda">
          <WhenNearViewport>
            <VodaPreview location={readyLocation} now={now} />
          </WhenNearViewport>
        </section>
      </div>

      {showDetailsSkeleton || nothingLoaded ? null : (
        <div className="mt-4">
          <NerdZone
            consensus={consensus}
            updatedAt={home.weatherUpdatedAt}
            offline={home.offline}
            clientMeta={home.clientMeta}
            showFieldSources={showFieldSources}
            onShowFieldSourcesChange={setShowFieldSources}
            fieldSourcesError={showFieldSources && home.forecast ? home.error : null}
            timeZone={timeZone}
            now={now}
          />
        </div>
      )}

      <DataUpdateFooter updatedAt={home.updatedAt} offline={home.offline} now={now} measured={measured} className="mb-2" />
    </AppPage>
  )
}
