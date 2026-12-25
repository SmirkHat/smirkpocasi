import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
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
import WarningBanner, { MissingWarnings } from '../components/WarningBanner'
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
import { useNearViewport } from '../hooks/useNearViewport'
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
import { formatClock, hourOfDay } from '../utils/formatters'
import { frostHint } from '../utils/frostHint'
import { DEFAULT_TIME_ZONE, daysFromToday } from '../utils/hourlyForecast'
import { inversionLine } from '../utils/inversionLine'
import { measuredNote } from '../utils/measuredNote'
import { applyNowcast } from '../utils/nowcastDays'
import { pickQuietLines, quotesDanger } from '../utils/quietLines'
import { momentOf, temperatureAt, withTemperatureAt } from '../utils/olderForecast'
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

function WhenNearViewport({ children }: { children: ReactNode }) {
  const [ref, near] = useNearViewport()
  return <div ref={ref} className="h-full min-h-48">{near ? children : null}</div>
}

/** What a bundle that is no longer current still says about this moment: its forecast, with the time it is from. */
function olderForecast(bundle, days, now) {
  if (!bundle) return null
  const moment = momentOf(bundle, now)
  const temperature = temperatureAt(days.flatMap((day) => day.hours), moment)
  if (temperature === null) return null
  return {
    temperature,
    days: withTemperatureAt(days, moment, temperature),
  }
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
  // Without a connection the last answer stays, for up to twelve hours. Its forecast does describe this moment, what was
  // measured or calculated for a moment hours ago does not.
  const isOutdated = home.offline
  const measured = consensusValues && !isOutdated ? measuredNote(consensus.temperatureMeasurement) : null
  const currentRain = isOutdated ? null : consensus?.currentRain
  const fieldSources = showFieldSources && !isOutdated ? consensus?.fieldSources : null
  const showPageSkeleton = home.loading && !home.weather
  const nothingLoaded = Boolean(home.error && !home.weather)
  // Once shown, the map stays: a refresh after a longer pause must not reset its zoom and frame.
  const [mapAllowed, setMapAllowed] = useState(false)
  if (!showPageSkeleton && !mapAllowed) setMapAllowed(true)
  const { forecast, weather, consensus: forecastInputs, updatedAt, clientMeta } = home
  const timeZone = weather?.timezone || DEFAULT_TIME_ZONE
  const { days: allDays, sourceNames: forecastSourceNames } = useMemo(
    () =>
      forecast ? { days: decodeForecast(forecast), sourceNames: undefined } : mergeBundleForecast({ weather, consensus: forecastInputs }),
    [forecast, weather, forecastInputs],
  )
  const older = useMemo(
    () => (isOutdated ? olderForecast({ updatedAt, clientMeta }, allDays, now) : null),
    [isOutdated, updatedAt, clientMeta, allDays, now],
  )
  const modelDays = useMemo(() => daysFromToday(older?.days ?? allDays, timeZone, now), [older, allDays, timeZone, now])
  // The hero comes first, everything under it one paint later.
  const showDetailsSkeleton = !useAfterPaint(!showPageSkeleton)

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
    () => rainOutlook({ steps, currentRain, now, timeZone }),
    [steps, currentRain, now, timeZone],
  )

  const warnings = home.warnings.filter((warning) => !(Date.parse(warning.expires) <= now))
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

  const weekend = useMemo(() => weekendChoice({ days, now, timeZone, warnings: home.warnings }), [days, now, timeZone, home.warnings])

  // The consensus keeps Prague time, the weather block the time of the place.
  const sunrise = toLocalDayMinutes(firstDailyValue(weather?.daily, 'sunrise')) ?? consensusValues?.sunrise ?? null
  const sunset = toLocalDayMinutes(firstDailyValue(weather?.daily, 'sunset')) ?? consensusValues?.sunset ?? null
  const weatherCode = currentWeatherCode({
    code: older ? upcomingHours(hours, now)[0]?.weatherCode : (consensusValues?.weatherCode ?? current?.weathercode),
    temperature: older ? older.temperature : consensusValues?.temperature,
    rainState: currentRain?.state,
    outlook,
  })
  const temperature = older ? older.temperature : (consensusValues?.temperature ?? current?.temperature_2m)
  const apparentTemperature = older ? null : (consensusValues?.apparentTemperature ?? current?.apparent_temperature)
  const feelsLike = temperature == null || apparentTemperature == null || Math.round(apparentTemperature) === Math.round(temperature) ? null : apparentTemperature
  const { label, Icon } = getWeatherInfo(weatherCode, {
    night: isNightHour(hourOfDay(new Date(now), timeZone), sunrise, sunset),
  })
  const info = {
    label: currentWeatherLabel(label, weatherCode, outlook),
    // No smirk without knowing that no warning is in force.
    calm: !home.warnings?.length && !home.warningsMissing && !quotesDanger(quietLines) && isCalmWeather(weatherCode),
    Icon,
  }

  useEffect(() => {
    if (!showPageSkeleton) whenIdle(() => loadRadarMap().catch(() => {}))
  }, [showPageSkeleton])

  return (
    <AppPage
      hero={
        <>
          {home.warningsMissing && !warnings.length ? <MissingWarnings /> : null}
          <WeatherHero
            location={readyLocation}
            image={placeImage}
            credit={photoCredit(placeImage)}
            now={now}
            clear={weatherCode != null && weatherCode <= 2}
            state={showPageSkeleton ? 'loading' : nothingLoaded ? 'failed' : 'ready'}
            staleNote={home.offline ? `${older ? 'Předpověď' : 'Data'} z ${formatClock(home.updatedAt)}` : null}
            current={
              showPageSkeleton ? (
                <CurrentWeatherSkeleton isEarly={!readyLocation} />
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
                warnings={<WarningBanner attribution={home.warningsAttribution} warnings={warnings} now={now} />}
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
                title={isOutdated ? `Podrobnosti z ${formatClock(home.updatedAt)}` : undefined}
                weather={home.weather}
                consensusValues={consensusValues}
                currentRain={currentRain}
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
