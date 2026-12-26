import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import {
  IconCheckFilled,
  IconMapPinFilled,
  IconSearchFilled,
  IconStarFilled,
  IconTrashFilled,
  IconXFilled,
} from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { apiUrl } from '@/lib/apiBase'
import { cn } from '@/lib/utils'
import { loadChosenPlace } from '../hooks/useHomeBundle'
import { useLocation } from '../hooks/useLocation'
import { useMeteostatHistory } from '../hooks/useMeteostatHistory'
import { useWeatherStore, type WeatherLocation } from '../store/weatherStore'
import { formatPlaceName } from '../utils/formatters'
import { hapticLight, hapticMedium } from '../utils/haptics'
import { badAnswer, failureMessage } from '../utils/loadFailure'
import {
  dedupeRemotePlaces,
  favoriteSubtitle,
  filterSavedPlaces,
  findMatchRange,
  placeSubtitle,
  savedPlaceLabel,
} from '../utils/locationSearch'

const MeteostatHistoryChart = lazy(() => import('./charts/MeteostatHistoryChart'))

const MIN_QUERY_LENGTH = 2
const SEARCH_DEBOUNCE_MS = 150

type GeocodeSuggestion = {
  id?: string
  name: string
  lat: number
  lon: number
  label?: string | null
  subtitle?: string | null
  fullName?: string | null
  source?: string | null
}

type SelectableItem =
  | { kind: 'favorite'; key: string; place: WeatherLocation }
  | { kind: 'remote'; key: string; place: GeocodeSuggestion }

function HighlightedText({ text, query }: { text: string; query: string }) {
  const range = findMatchRange(text, query)
  if (!range) return <>{text}</>
  const [start, end] = range
  return (
    <>
      {text.slice(0, start)}
      <mark className="rounded-[3px] bg-primary/25 text-foreground">{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  )
}

function NoticeBanner({ variant, children }: { variant: 'error' | 'warning'; children: string }) {
  return (
    <div
      role="alert"
      className={cn(
        'motion-panel mx-2 mb-1.5 rounded-lg border px-3 py-2 text-xs leading-snug',
        variant === 'error'
          ? 'border-destructive/40 bg-destructive/10 text-destructive-foreground'
          : 'border-warning/40 bg-warning/10 text-warning-foreground',
      )}
    >
      {children}
    </div>
  )
}

function GeocodeFooter() {
  const linkClass = 'underline underline-offset-2 hover:text-foreground'
  return (
    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-[11px] leading-snug text-muted-foreground">
      <span>
        <a className={linkClass} href="https://open-meteo.com/en/docs/geocoding-api" rel="noreferrer" target="_blank">
          Open-Meteo
        </a>
        {' · '}
        <a className={linkClass} href="https://photon.komoot.io/" rel="noreferrer" target="_blank">
          Photon
        </a>
        {' · '}
        <a className={linkClass} href="https://nominatim.org/" rel="noreferrer" target="_blank">
          Nominatim
        </a>
      </span>
      <a className={linkClass} href="https://www.openstreetmap.org/copyright" rel="noreferrer" target="_blank">
        © OpenStreetMap
      </a>
    </footer>
  )
}

export default function LocationPickerDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { detectLocation, clearGpsMessages, loadingGps, gpsError, gpsNotice } = useLocation()
  const location = useWeatherStore((state) => state.location)
  const favorites = useWeatherStore((state) => state.favorites)
  const setLocation = useWeatherStore((state) => state.setLocation)
  const addFavorite = useWeatherStore((state) => state.addFavorite)
  const removeFavorite = useWeatherStore((state) => state.removeFavorite)
  const restoreFavorite = useWeatherStore((state) => state.restoreFavorite)

  // Removed rows stay in place until close so a removal can be undone and rapid taps do not hit a shifted neighbour.
  const [orderBefore, setOrderBefore] = useState<WeatherLocation[] | null>(null)
  const [restored, setRestored] = useState<string | null>(null)
  const listed = orderBefore ?? favorites

  const searchRef = useRef<HTMLInputElement>(null)
  const optionRefs = useRef<Map<string, HTMLElement>>(new Map())

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GeocodeSuggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(-1)

  const trimmedQuery = query.trim()
  const searching = trimmedQuery.length >= MIN_QUERY_LENGTH
  const meteostat = useMeteostatHistory(open ? location : null)
  const apiKeyProvidersEnabled = import.meta.env.VITE_ENABLE_API_KEY_PROVIDERS === 'true'

  useEffect(() => {
    if (!open) {
      setQuery('')
      setResults([])
      setError(null)
      setLoading(false)
      setOrderBefore(null)
      setRestored(null)
      setActiveIndex(-1)
      clearGpsMessages()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resets once per close; the setter identity is irrelevant
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    if (trimmedQuery.length < MIN_QUERY_LENGTH) {
      setResults([])
      setLoading(false)
      setError(null)
      return undefined
    }

    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => {
      setLoading(true)
      setError(null)
      fetch(apiUrl(`/api/geocode?q=${encodeURIComponent(trimmedQuery)}`), { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw badAnswer(response)
          return response.json()
        })
        .then((items) => setResults(Array.isArray(items) ? items : []))
        .catch((searchError) => {
          if (searchError.name !== 'AbortError') {
            setResults([])
            setError(failureMessage(searchError))
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timeoutId)
      controller.abort()
    }
  }, [open, trimmedQuery])

  const isKept = (favorite: WeatherLocation) =>
    favorites.some((kept) => kept.name === favorite.name && kept.lat === favorite.lat && kept.lon === favorite.lon)

  const visibleFavorites = useMemo(() => {
    if (!trimmedQuery) return listed
    return filterSavedPlaces(listed.filter(isKept), trimmedQuery)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- favorites is the live source for isKept
  }, [listed, favorites, trimmedQuery])

  const remoteSuggestions = useMemo(
    () => (searching ? dedupeRemotePlaces(results, visibleFavorites) : []),
    [searching, results, visibleFavorites],
  )

  const selectableItems = useMemo<SelectableItem[]>(() => {
    const savedItems: SelectableItem[] = visibleFavorites
      .filter(isKept)
      .map((place) => ({
        kind: 'favorite',
        key: `fav:${place.name}:${place.lat}:${place.lon}`,
        place,
      }))
    const remoteItems: SelectableItem[] = remoteSuggestions.map((place) => ({
      kind: 'remote',
      key: `rem:${place.id || `${place.lat}-${place.lon}`}`,
      place,
    }))
    return [...savedItems, ...remoteItems]
    // eslint-disable-next-line react-hooks/exhaustive-deps -- favorites is the live source for isKept
  }, [visibleFavorites, favorites, remoteSuggestions])

  const indexByKey = useMemo(() => {
    const map = new Map<string, number>()
    selectableItems.forEach((item, index) => map.set(item.key, index))
    return map
  }, [selectableItems])

  useEffect(() => {
    if (!trimmedQuery || selectableItems.length === 0) {
      setActiveIndex(-1)
      return
    }
    const firstNonCurrent = selectableItems.findIndex(
      (item) =>
        item.kind === 'remote' ||
        !(
          item.place.name === location.name &&
          item.place.lat === location.lat &&
          item.place.lon === location.lon
        ),
    )
    setActiveIndex(firstNonCurrent >= 0 ? firstNonCurrent : 0)
  }, [trimmedQuery, selectableItems, location.name, location.lat, location.lon])

  useEffect(() => {
    if (activeIndex < 0) return
    const active = selectableItems[activeIndex]
    if (!active) return
    optionRefs.current.get(active.key)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, selectableItems])

  function choosePlace(place: GeocodeSuggestion) {
    const label = savedPlaceLabel(place)
    const nextLocation: WeatherLocation = {
      name: place.name,
      lat: place.lat,
      lon: place.lon,
      ...(label ? { label } : {}),
      ...(place.fullName ? { fullName: place.fullName } : {}),
      ...(place.source ? { source: place.source } : {}),
    }
    hapticMedium()
    loadChosenPlace(nextLocation)
    setLocation(nextLocation)
    addFavorite(nextLocation)
    onOpenChange(false)
  }

  function chooseFavorite(favorite: WeatherLocation) {
    hapticMedium()
    loadChosenPlace(favorite)
    // A favorite saved from GPS is still a deliberate choice: detection must leave it alone.
    setLocation({ ...favorite, source: 'favorite' })
    onOpenChange(false)
  }

  function selectItem(item: SelectableItem) {
    if (item.kind === 'favorite') chooseFavorite(item.place)
    else choosePlace(item.place)
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      if (!selectableItems.length) return
      event.preventDefault()
      setActiveIndex((prev) => (prev + 1) % selectableItems.length)
    } else if (event.key === 'ArrowUp') {
      if (!selectableItems.length) return
      event.preventDefault()
      setActiveIndex((prev) => (prev <= 0 ? selectableItems.length - 1 : prev - 1))
    } else if (event.key === 'Home' && selectableItems.length > 0 && event.ctrlKey) {
      event.preventDefault()
      setActiveIndex(0)
    } else if (event.key === 'End' && selectableItems.length > 0 && event.ctrlKey) {
      event.preventDefault()
      setActiveIndex(selectableItems.length - 1)
    } else if (event.key === 'Enter') {
      const target = activeIndex >= 0 ? selectableItems[activeIndex] : selectableItems[0]
      if (!target) return
      event.preventDefault()
      selectItem(target)
    }
  }

  const activeOptionKey = activeIndex >= 0 ? selectableItems[activeIndex]?.key : undefined
  const activeOptionId = activeOptionKey ? `loc-opt-${encodeURIComponent(activeOptionKey)}` : undefined
  const hasSavedSection = visibleFavorites.length > 0
  const hasRemoteSection = searching && (loading || remoteSuggestions.length > 0)
  const showEmptySearch = searching && !loading && !error && remoteSuggestions.length === 0 && !hasSavedSection

  function registerOptionRef(key: string) {
    return (el: HTMLElement | null) => {
      if (el) optionRefs.current.set(key, el)
      else optionRefs.current.delete(key)
    }
  }

  function renderFavoriteRow(favorite: WeatherLocation) {
    const placeName = formatPlaceName(favorite.name) || favorite.name
    const rowKey = `${favorite.name}:${favorite.lat}:${favorite.lon}`
    const kept = isKept(favorite)

    if (!kept) {
      return (
        <div
          key={rowKey}
          className="motion-fade flex min-h-11 items-center justify-between gap-3 rounded-lg bg-background px-3 py-1.5"
          role="status"
        >
          <span className="min-w-0 truncate text-sm text-muted-foreground">{placeName} odebráno</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            autoFocus
            onClick={() => {
              setRestored(favorite.name)
              restoreFavorite(favorite, listed)
            }}
          >
            Vrátit
            <span className="sr-only">{placeName}</span>
          </Button>
        </div>
      )
    }

    const itemKey = `fav:${rowKey}`
    const optionIndex = indexByKey.get(itemKey) ?? -1
    const highlighted = optionIndex >= 0 && optionIndex === activeIndex
    const isCurrent =
      location.name === favorite.name &&
      location.lat === favorite.lat &&
      location.lon === favorite.lon
    const detail = favoriteSubtitle(favorite, listed)

    return (
      <div
        key={rowKey}
        ref={registerOptionRef(itemKey)}
        className={cn(
          'flex min-h-11 items-center gap-1 rounded-lg pr-1 transition-colors duration-(--t-fast) ease-(--ease-out)',
          highlighted && 'bg-accent text-accent-foreground',
          !highlighted && 'hover:bg-foreground/7',
        )}
      >
        <button
          id={`loc-opt-${encodeURIComponent(itemKey)}`}
          type="button"
          role="option"
          aria-selected={highlighted}
          aria-current={isCurrent ? 'true' : undefined}
          autoFocus={favorite.name === restored}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onMouseEnter={() => {
            if (trimmedQuery) setActiveIndex(optionIndex)
          }}
          onClick={() => chooseFavorite(favorite)}
        >
          <IconStarFilled
            className={cn('size-4 shrink-0', isCurrent ? 'text-primary' : 'text-muted-foreground')}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold leading-tight text-foreground">
              <HighlightedText text={placeName} query={trimmedQuery} />
            </span>
            {detail ? (
              <span
                className={cn(
                  'mt-0.5 block truncate text-xs leading-tight',
                  highlighted ? 'text-foreground/75' : 'text-muted-foreground',
                )}
              >
                <HighlightedText text={detail} query={trimmedQuery} />
              </span>
            ) : null}
          </span>
          {isCurrent ? (
            <>
              <IconCheckFilled className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="sr-only">Aktivní</span>
            </>
          ) : null}
        </button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted-foreground hover:text-foreground"
          aria-label={`Odebrat ${placeName}`}
          onClick={() => {
            setOrderBefore(listed)
            removeFavorite(favorite)
          }}
        >
          <IconTrashFilled aria-hidden="true" />
        </Button>
      </div>
    )
  }

  function renderRemoteRow(place: GeocodeSuggestion) {
    const placeName = formatPlaceName(place.name) || place.name
    const itemKey = `rem:${place.id || `${place.lat}-${place.lon}`}`
    const optionIndex = indexByKey.get(itemKey) ?? -1
    const highlighted = optionIndex >= 0 && optionIndex === activeIndex
    const detail = placeSubtitle(place)

    return (
      <button
        key={itemKey}
        id={`loc-opt-${encodeURIComponent(itemKey)}`}
        ref={registerOptionRef(itemKey)}
        type="button"
        role="option"
        aria-selected={highlighted}
        className={cn(
          'flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none transition-[background-color,color,transform] duration-(--t-fast) ease-(--ease-out) active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          highlighted ? 'bg-accent text-accent-foreground' : 'hover:bg-foreground/7',
        )}
        onMouseEnter={() => setActiveIndex(optionIndex)}
        onClick={() => choosePlace(place)}
      >
        <IconMapPinFilled
          className={cn('size-4 shrink-0', highlighted ? 'text-primary' : 'text-muted-foreground')}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold leading-tight text-foreground">
            <HighlightedText text={placeName} query={trimmedQuery} />
          </span>
          {detail ? (
            <span
              className={cn(
                'mt-0.5 block truncate text-xs leading-tight',
                highlighted ? 'text-foreground/75' : 'text-muted-foreground',
              )}
            >
              {detail}
            </span>
          ) : null}
        </span>
        {highlighted ? (
          <span className="hidden shrink-0 text-[11px] font-medium text-foreground/60 sm:inline" aria-hidden="true">
            ↵
          </span>
        ) : null}
      </button>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup
        placement="top"
        hideClose
        // On a phone the keyboard would cover the saved places, which most visits are after. Not `autoFocus`: it takes the
        // focus before the dialog notes where to give it back.
        initialFocus={window.matchMedia('(pointer: fine)').matches ? searchRef : undefined}
      >
        <DialogTitle className="sr-only">Výběr místa</DialogTitle>

        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 transition-[border-color] duration-(--t-fast) ease-(--ease-out) focus-within:border-primary">
          <IconSearchFilled className="size-4.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={searchRef}
            type="text"
            inputMode="search"
            enterKeyHint="go"
            role="combobox"
            aria-autocomplete="list"
            aria-controls="location-suggestions"
            aria-expanded={selectableItems.length > 0}
            aria-activedescendant={activeOptionId}
            aria-label="Hledat město nebo adresu"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Hledat město…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-[15px]"
          />
          {query ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="shrink-0 text-muted-foreground hover:text-foreground"
              aria-label="Vymazat hledání"
              onClick={() => {
                setQuery('')
                setResults([])
                setError(null)
                searchRef.current?.focus()
              }}
            >
              <IconXFilled aria-hidden="true" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Moje poloha"
            title="Moje poloha (GPS nebo odhad podle sítě)"
            className="h-8 shrink-0 gap-1.5 border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-accent"
            onClick={() => {
              hapticLight()
              void detectLocation(() => onOpenChange(false))
            }}
            loading={loadingGps}
          >
            <IconMapPinFilled className="size-3.5 text-primary" aria-hidden="true" />
            {loadingGps ? 'Hledám' : 'Poloha'}
          </Button>
          <span className="h-5 w-px shrink-0 bg-border" aria-hidden="true" />
          <DialogClose
            aria-label="Zavřít"
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0 text-muted-foreground hover:text-foreground"
              />
            }
          >
            <IconXFilled aria-hidden="true" />
          </DialogClose>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]">
          {gpsError ? <NoticeBanner variant="error">{gpsError}</NoticeBanner> : null}
          {gpsNotice && !gpsError ? <NoticeBanner variant="warning">{gpsNotice}</NoticeBanner> : null}
          {error ? <NoticeBanner variant="error">{`Hledání se nepodařilo. ${error}`}</NoticeBanner> : null}

          <div id="location-suggestions" role="listbox" aria-label="Místa" className="px-2">
            {hasSavedSection ? (
              <div role="group" aria-label="Uložená místa">
                <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">Uložená místa</p>
                <div className="space-y-0.5">{visibleFavorites.map(renderFavoriteRow)}</div>
              </div>
            ) : !trimmedQuery ? (
              <div className="px-3 py-8 text-center">
                <p className="text-sm font-medium text-foreground">Zatím nic uloženého</p>
                <p className="mt-1 text-xs text-muted-foreground">Vyhledané místo se po výběru uloží samo.</p>
              </div>
            ) : null}

            {hasSavedSection && hasRemoteSection ? <div className="my-2 h-px bg-border" role="separator" /> : null}

            {hasRemoteSection ? (
              <div role="group" aria-label="Návrhy" className="motion-fade">
                <div className="flex items-center justify-between px-2.5 pb-1">
                  <p className="text-xs font-medium text-muted-foreground">Návrhy</p>
                  {loading ? <span className="text-xs text-muted-foreground">Hledám…</span> : null}
                </div>
                {remoteSuggestions.length > 0 ? (
                  <div className="space-y-0.5">{remoteSuggestions.map(renderRemoteRow)}</div>
                ) : null}
              </div>
            ) : null}

            {trimmedQuery.length === 1 && !hasSavedSection ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                Napiš alespoň 2 znaky pro vyhledání.
              </p>
            ) : null}

            {showEmptySearch ? (
              <div className="motion-fade px-3 py-8 text-center">
                <p className="text-sm font-medium text-foreground">Nic nenalezeno</p>
                <p className="mt-1 text-xs text-muted-foreground">Zkus kratší název nebo bez přívlastků.</p>
              </div>
            ) : null}
          </div>

          {apiKeyProvidersEnabled ? (
            <section className="mx-2 mt-2 border-t border-border px-2 pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">Historie (Meteostat)</h3>
                {meteostat.loading ? <span className="text-xs text-muted-foreground">Načítání…</span> : null}
              </div>
              {meteostat.data?.disabled ? (
                <p className="text-xs text-muted-foreground">
                  Meteostat je zapnutý flagem, ale na serveru chybí <code>METEOSTAT_KEY</code>.
                </p>
              ) : null}
              {meteostat.error ? <NoticeBanner variant="error">{meteostat.error}</NoticeBanner> : null}
              {meteostat.data?.station ? (
                <p className="mb-2 text-xs text-muted-foreground">
                  Bod {meteostat.data.station.name}
                  {meteostat.data.attribution ? ` · ${meteostat.data.attribution}` : ''}
                </p>
              ) : null}
              {meteostat.data?.days?.length ? (
                <>
                  <Suspense fallback={<div className="h-48" />}>
                    <MeteostatHistoryChart days={meteostat.data.days} />
                  </Suspense>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[28rem] text-left text-xs">
                      <thead className="text-muted-foreground">
                        <tr>
                          <th className="py-1 pr-3 font-medium">Den</th>
                          <th className="py-1 pr-3 font-medium">Ø</th>
                          <th className="py-1 pr-3 font-medium">Min</th>
                          <th className="py-1 pr-3 font-medium">Max</th>
                          <th className="py-1 font-medium">Srážky</th>
                        </tr>
                      </thead>
                      <tbody>
                        {meteostat.data.days.map((day: any) => (
                          <tr key={day.date} className="border-t border-border">
                            <td className="py-1.5 pr-3">{day.date}</td>
                            <td className="py-1.5 pr-3">{day.tavg != null ? `${day.tavg}°` : '—'}</td>
                            <td className="py-1.5 pr-3">{day.tmin != null ? `${day.tmin}°` : '—'}</td>
                            <td className="py-1.5 pr-3">{day.tmax != null ? `${day.tmax}°` : '—'}</td>
                            <td className="py-1.5">{day.prcp != null ? `${day.prcp} mm` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </section>
          ) : null}
        </div>

        <GeocodeFooter />
      </DialogPopup>
    </Dialog>
  )
}
