import type { ReactNode } from 'react'
import type { HomeFields, HomeStage } from '../utils/homeFields'
import type { HomeView } from '../utils/homeView'
import { formatClock, formatPlaceName } from '../utils/formatters'
import { isAutoLocation, isPreciseLocation } from '../utils/locationPolicy'
import { readShowFieldSources } from '@/lib/showFieldSources'
import type { FieldSourceEntry } from './FieldSources'
import NextHours from './NextHours'
import WarningBanner, { MissingWarnings } from './WarningBanner'
import WeatherHero from './WeatherHero'

type Place = { name?: string; lat?: number; lon?: number; source?: string; accuracyMeters?: number } | null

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
  if (stage === 'older' && !view.isBlank) return `Předpověď z ${at}, načítá se novější`
  if (stage === 'first') return 'První odhad, upřesňuje se'
  if (stage === 'rough') return 'Hrubý odhad, přesnější se nepodařilo načíst'
  if (stage === 'offline') return `${view.isBlank ? 'Data' : 'Předpověď'} z ${at}, novější se nepodařilo načíst`
  return home.warningsMissing && !view.warnings.length ? <MissingWarnings /> : null
}

/**
 * The part of the page people come for: the weather of now and the next 24 hours. The script that draws the page before
 * the app has loaded uses it too, so it holds nothing that needs the app.
 */
export function HomeTop({ stage, place, home, view, now, isLocating = false, onPickPlace, onRetry, error = null, temperatureSources, feelsLikeSources }: {
  stage: HomeStage
  /** Null until it is known where the visitor is. */
  place: Place
  home: HomeFields
  view: HomeView
  now: number
  isLocating?: boolean
  onPickPlace?: () => void
  onRetry?: () => Promise<unknown>
  error?: string | null
  temperatureSources?: FieldSourceEntry[] | null
  feelsLikeSources?: FieldSourceEntry[] | null
}): ReactNode {
  const isWaiting = stage === 'blank' || stage === 'older' || stage === 'first'
  const coords =
    place && Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon))
      ? { lat: Number(place.lat), lon: Number(place.lon) }
      : null
  return (
    <>
      <WeatherHero
        placeName={place ? formatPlaceName(place.name) || 'Vybraná poloha' : null}
        onPickPlace={onPickPlace}
        note={stageNote(stage, home, view) ?? placeNote(place, isLocating)}
        isWaiting={isWaiting}
        waitingText={place ? 'Načítá se předpověď…' : 'Zjišťuje se, kde jsi…'}
        failure={stage === 'failed' ? { message: error ?? '', onRetry: onRetry! } : null}
        weather={view}
        outlook={view.outlook}
        quietLines={view.quietLines}
        warnings={<WarningBanner attribution={home.warningsAttribution} warnings={view.warnings} now={now} />}
        coords={coords}
        hasSourceRow={readShowFieldSources()}
        temperatureSources={temperatureSources}
        feelsLikeSources={feelsLikeSources}
      />
      {stage === 'failed' ? null : (
        <div className="mx-auto w-full max-w-6xl px-3 pt-3 sm:px-6 sm:pt-4 lg:px-8">
          <NextHours hours={view.hours} now={now} timeZone={view.timeZone} sunrise={view.sunrise} sunset={view.sunset} />
        </div>
      )}
    </>
  )
}
