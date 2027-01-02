import type { ReactNode } from 'react'
import type { HeroSky } from '../config/heroSky'
import type { HomeFields, HomeStage } from '../utils/homeFields'
import type { HomeView } from '../utils/homeView'
import { formatClock, formatPlaceName } from '../utils/formatters'
import { isAutoLocation, isPreciseLocation } from '../utils/locationPolicy'
import { readShowFieldSources } from '@/lib/showFieldSources'
import type { FieldSourceEntry } from './FieldSources'
import { HOME_GRID_CLASS } from './homeLayout'
import { useReadingMotion } from './useReadingMotion'
import NextHours from './NextHours'
import WarningBanner, { MissingWarnings } from './WarningBanner'
import SlovakBorder from './SlovakBorder'
import WeatherHero from './WeatherHero'

type Place = { name?: string; lat?: number; lon?: number; source?: string; accuracyMeters?: number; population?: number } | null

function placeNote(place: Place, isLocating: boolean) {
  if (!place || !isAutoLocation(place)) return null
  if (isPreciseLocation(place)) {
    const meters = place.accuracyMeters ?? 0
    return meters >= 1000 ? `Poloha s přesností ± ${Math.round(meters / 1000)} km` : null
  }
  return isLocating ? 'Přibližná poloha, zpřesňuje se' : 'Přibližná poloha'
}

function stageNote(stage: HomeStage, home: HomeFields, view: HomeView): ReactNode {
  const at = formatClock(home.updatedAt, view.timeZone)
  if (stage === 'older' && !view.isBlank) return `Předpověď z ${at} · aktualizuji…`
  if (stage === 'first') return 'První odhad'
  if (stage === 'rough') return 'K dispozici je jen první odhad'
  if (stage === 'offline') return `${view.isBlank ? 'Data' : 'Předpověď'} z ${at}, novější se nepodařilo načíst`
  return home.warningsMissing && !view.warnings.length ? <MissingWarnings /> : null
}

/**
 * The part of the page people come for: the weather of now and the next 24 hours. The script that draws the page before
 * the app has loaded uses it too, so it holds nothing that needs the app.
 */
export function HomeTop({ stage, place, home, view, now, sky = null, isLocating = false, onPickPlace, onRetry, error = null, temperatureSources, feelsLikeSources }: {
  stage: HomeStage
  /** Null until it is known where the visitor is. */
  place: Place
  home: HomeFields
  view: HomeView
  now: number
  /** What the satellite and the radar see over the place. */
  sky?: HeroSky | null
  isLocating?: boolean
  onPickPlace?: () => void
  onRetry?: () => Promise<unknown>
  error?: string | null
  temperatureSources?: FieldSourceEntry[] | null
  feelsLikeSources?: FieldSourceEntry[] | null
}): ReactNode {
  const isWaiting = stage === 'blank' || stage === 'older' || stage === 'first'
  const hoursRef = useReadingMotion<HTMLDivElement>(view.hours.length ? 'ready' : null)
  const coords =
    place && Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon))
      ? { lat: Number(place.lat), lon: Number(place.lon), ...(place.population ? { population: place.population } : {}) }
      : null
  return (
    <>
      <WeatherHero
        placeName={place ? formatPlaceName(place.name) || 'Vybraná poloha' : null}
        onPickPlace={onPickPlace}
        note={stageNote(stage, home, view) ?? placeNote(place, isLocating)}
        isWaiting={isWaiting}
        waitingText={!isWaiting ? 'Teplota není k dispozici' : place ? 'Načítám předpověď…' : 'Zjišťuji polohu…'}
        failure={stage === 'failed' ? { message: error ?? '', onRetry: onRetry! } : null}
        update={home.updatedAt && !isWaiting && !view.isBlank ? {
          time: formatClock(home.updatedAt, view.timeZone),
          refresh: onRetry,
          failed: Boolean(error),
        } : null}
        weather={view}
        outlook={view.outlook}
        quietLines={view.quietLines}
        warnings={<>
          <WarningBanner attribution={home.warningsAttribution} warnings={view.warnings} now={now} />
          <SlovakBorder report={home.slovakBorder} now={now} />
        </>}
        coords={coords}
        sky={sky}
        hasSourceRow={readShowFieldSources()}
        temperatureSources={temperatureSources}
        feelsLikeSources={feelsLikeSources}
      />
      {stage === 'failed' ? null : (
        <div ref={hoursRef} className="mx-auto w-full max-w-6xl px-3 pt-3 sm:px-6 sm:pt-4 lg:px-8">
          {stage === 'blank' ? (
            <div aria-hidden="true" className="rounded-2xl bg-card p-4 sm:p-5">
              <div className="flex h-64 flex-col justify-between">
                <div className="h-4 w-24 rounded-full bg-foreground/7" />
                <div className="grid grow grid-cols-8 items-center gap-3">
                  {Array.from({ length: 8 }, (_, i) => <span key={i} className="mx-auto h-2/3 w-full max-w-12 rounded-lg bg-foreground/4" />)}
                </div>
                <div className="h-3 rounded-full bg-foreground/5" />
              </div>
            </div>
          ) : (
            <NextHours hours={view.hours} now={now} timeZone={view.timeZone} sunrise={view.sunrise} sunset={view.sunset} />
          )}
        </div>
      )}
      {stage === 'blank' ? (
        <div aria-hidden="true" className={HOME_GRID_CLASS}>
          <div className="divide-y divide-border rounded-2xl bg-card px-4 sm:px-5">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex h-16 items-center justify-between">
                <span className="h-3 w-16 rounded-full bg-foreground/7" />
                <span className="h-2 w-1/3 rounded-full bg-foreground/5" />
              </div>
            ))}
          </div>
          <div className="hidden aspect-square rounded-2xl bg-card lg:block" />
        </div>
      ) : null}
    </>
  )
}
