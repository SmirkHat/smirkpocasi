import { Suspense, lazy, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  IconAlertTriangleFilled,
  IconCheckFilled,
  IconMapPinFilled,
  IconSearchFilled,
  IconStarFilled,
  IconTrashFilled,
  IconXFilled,
} from '@/components/ui/icons'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
  | { kind: 'locate'; key: string }
  | { kind: 'favorite'; key: string; place: WeatherLocation }
  | { kind: 'remote'; key: string; place: GeocodeSuggestion }

const LOCATE: SelectableItem = { kind: 'locate', key: 'locate' }

const optionId = (key: string) => `loc-opt-${encodeURIComponent(key)}`

/** Under a mouse at rest a list scrolled by the arrow keys moves too, and that must not change the chosen row. */
function isMouseMove(event: PointerEvent) {
  return event.pointerType === 'mouse' && (event.movementX !== 0 || event.movementY !== 0)
}

const ROW_TINT = 'rounded-lg transition-colors duration-(--t-fast) ease-(--ease-out) active:bg-foreground/14'
const OPTION_CLASS =
  'flex min-h-11 w-full min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset'

function HighlightedText({ text, query }: { text: string; query: string }) {
  const range = findMatchRange(text, query)
  if (!range) return <>{text}</>
  const [start, end] = range
  return (
    <>
      {text.slice(0, start)}
      <mark className="rounded-[3px] bg-foreground/12 text-inherit">{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  )
}

function RowText({ name, detail, query, matchDetail = false }: { name: string; detail?: string; query: string; matchDetail?: boolean }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-base leading-tight font-medium sm:text-sm sm:leading-tight">
        <HighlightedText text={name} query={query} />
      </span>
      {detail ? (
        <span className="mt-0.5 block truncate text-xs leading-tight text-muted-foreground">
          {matchDetail ? <HighlightedText text={detail} query={query} /> : detail}
        </span>
      ) : null}
    </span>
  )
}

function Kbd({ children }: { children: string }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-foreground/10 px-1 font-sans text-xs text-foreground">{children}</kbd>
}

/** On the row that Enter would open, for those who have an Enter. */
function EnterHint() {
  return (
    <span className="hidden shrink-0 pointer-fine:sm:inline" aria-hidden="true">
      <Kbd>↵</Kbd>
    </span>
  )
}

function GroupLabel({ children, note }: { children: string; note?: string | null }) {
  return (
    <div className="flex items-center justify-between px-3 pt-2 pb-1.5 text-xs text-muted-foreground">
      <p className="font-medium">{children}</p>
      {note ? <span className="motion-fade">{note}</span> : null}
    </div>
  )
}

function Hint({ title, children }: { title?: string; children: string }) {
  return (
    <div className="motion-fade px-3 py-10 text-center text-balance">
      {title ? <p className="text-sm font-medium">{title}</p> : null}
      <p className="mt-1 text-sm text-muted-foreground">{children}</p>
    </div>
  )
}

function Notice({ variant, children }: { variant: 'error' | 'warning'; children: string }) {
  return (
    <Alert variant={variant} className="motion-panel mb-2 rounded-lg px-3 py-2.5">
      <IconAlertTriangleFilled aria-hidden="true" />
      <AlertDescription className="text-foreground">{children}</AlertDescription>
    </Alert>
  )
}

function PickerFooter() {
  const linkClass = 'relative underline underline-offset-2 hover:text-foreground pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3.5'
  return (
    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border px-5 py-2.5 text-xs text-muted-foreground max-sm:px-4">
      <p className="flex flex-wrap gap-x-2.5 gap-y-1 max-sm:grow">
        <a className={linkClass} href="https://open-meteo.com/en/docs/geocoding-api" rel="noreferrer" target="_blank">
          Open-Meteo
        </a>
        <a className={linkClass} href="https://photon.komoot.io/" rel="noreferrer" target="_blank">
          Photon
        </a>
        <a className={linkClass} href="https://nominatim.org/" rel="noreferrer" target="_blank">
          Nominatim
        </a>
        <a className={cn(linkClass, 'max-sm:ml-auto max-[22rem]:ml-0')} href="https://www.openstreetmap.org/copyright" rel="noreferrer" target="_blank">
          © OpenStreetMap
        </a>
      </p>
      <p className="hidden items-center gap-3 pointer-fine:sm:flex" aria-hidden="true">
        <span className="flex items-center gap-1.5">
          <Kbd>↑↓</Kbd>
          vybrat
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>↵</Kbd>
          otevřít
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>Esc</Kbd>
          zavřít
        </span>
      </p>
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

  const popupRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const optionRefs = useRef<Map<string, HTMLElement>>(new Map())
  const movedByKey = useRef(false)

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
    return [...(trimmedQuery ? [] : [LOCATE]), ...savedItems, ...remoteItems]
    // eslint-disable-next-line react-hooks/exhaustive-deps -- favorites is the live source for isKept
  }, [visibleFavorites, favorites, remoteSuggestions, trimmedQuery])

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
        item.kind !== 'favorite' ||
        !(
          item.place.name === location.name &&
          item.place.lat === location.lat &&
          item.place.lon === location.lon
        ),
    )
    setActiveIndex(firstNonCurrent >= 0 ? firstNonCurrent : 0)
  }, [trimmedQuery, selectableItems, location.name, location.lat, location.lon])

  useEffect(() => {
    if (activeIndex < 0 || !movedByKey.current) return
    movedByKey.current = false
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

  function locate() {
    if (loadingGps) return
    hapticLight()
    void detectLocation(() => onOpenChange(false))
  }

  function selectItem(item: SelectableItem) {
    if (item.kind === 'locate') locate()
    else if (item.kind === 'favorite') chooseFavorite(item.place)
    else choosePlace(item.place)
  }

  function moveTo(event: React.KeyboardEvent, index: number) {
    if (!selectableItems.length) return
    event.preventDefault()
    movedByKey.current = true
    setActiveIndex(index)
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    const last = selectableItems.length - 1
    if (event.key === 'ArrowDown') moveTo(event, activeIndex >= last ? 0 : activeIndex + 1)
    else if (event.key === 'ArrowUp') moveTo(event, activeIndex <= 0 ? last : activeIndex - 1)
    else if (event.key === 'Home' && event.ctrlKey) moveTo(event, 0)
    else if (event.key === 'End' && event.ctrlKey) moveTo(event, last)
    else if (event.key === 'Enter') {
      // Nothing is marked yet: a place is meant, not a question about the position.
      const target = selectableItems[activeIndex] ?? selectableItems.find((item) => item.kind !== 'locate')
      if (!target) return
      event.preventDefault()
      selectItem(target)
    }
  }

  const activeOptionKey = activeIndex >= 0 ? selectableItems[activeIndex]?.key : undefined
  const activeOptionId = activeOptionKey ? optionId(activeOptionKey) : undefined
  const hasSavedSection = visibleFavorites.length > 0
  const hasRemoteSection = searching && (loading || remoteSuggestions.length > 0)
  const showEmptySearch = searching && !loading && !error && remoteSuggestions.length === 0 && !hasSavedSection

  function registerOptionRef(key: string) {
    return (el: HTMLElement | null) => {
      if (el) optionRefs.current.set(key, el)
      else optionRefs.current.delete(key)
    }
  }

  /** The one marked row, moved by the arrow keys and by the mouse alike. */
  function markable(key: string) {
    const index = indexByKey.get(key) ?? -1
    const isActive = index >= 0 && index === activeIndex
    return {
      isActive,
      tint: cn(ROW_TINT, isActive && 'bg-foreground/9'),
      onPointerMove: (event: PointerEvent) => {
        if (isMouseMove(event)) setActiveIndex(index)
      },
    }
  }

  function renderLocateRow() {
    const { isActive, tint, onPointerMove } = markable(LOCATE.key)
    return (
      <button
        id={optionId(LOCATE.key)}
        ref={registerOptionRef(LOCATE.key)}
        type="button"
        role="option"
        aria-selected={isActive}
        aria-busy={loadingGps}
        className={cn(OPTION_CLASS, tint)}
        onPointerMove={onPointerMove}
        onClick={locate}
      >
        <IconMapPinFilled className="size-4.5 shrink-0" aria-hidden="true" />
        <RowText name="Moje poloha" detail={loadingGps ? 'Hledám…' : 'GPS nebo odhad podle sítě'} query="" />
        {isActive ? <EnterHint /> : null}
      </button>
    )
  }

  function renderFavoriteRow(favorite: WeatherLocation) {
    const placeName = formatPlaceName(favorite.name) || favorite.name
    const rowKey = `${favorite.name}:${favorite.lat}:${favorite.lon}`

    if (!isKept(favorite)) {
      return (
        <div key={rowKey} className="motion-fade flex min-h-12 items-center justify-between gap-3 rounded-lg bg-foreground/5 py-1.5 pr-2 pl-3" role="status">
          <span className="min-w-0 truncate text-sm text-muted-foreground">{placeName} odebráno</span>
          <Button
            type="button"
            variant="secondary"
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
    const { isActive, tint, onPointerMove } = markable(itemKey)
    const isCurrent =
      location.name === favorite.name &&
      location.lat === favorite.lat &&
      location.lon === favorite.lon

    return (
      <div
        key={rowKey}
        ref={registerOptionRef(itemKey)}
        data-marked={isActive || undefined}
        className={cn('group flex min-h-12 items-center pr-2', tint)}
        onPointerMove={onPointerMove}
      >
        <button
          id={optionId(itemKey)}
          type="button"
          role="option"
          aria-selected={isActive}
          aria-current={isCurrent ? 'true' : undefined}
          autoFocus={favorite.name === restored}
          className={OPTION_CLASS}
          onClick={() => chooseFavorite(favorite)}
        >
          <IconStarFilled className={cn('size-4.5 shrink-0', isCurrent ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
          <RowText name={placeName} detail={favoriteSubtitle(favorite, listed)} query={trimmedQuery} matchDetail />
          {isActive ? <EnterHint /> : null}
          {isCurrent ? (
            <>
              <IconCheckFilled className="size-4.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="sr-only">Aktivní</span>
            </>
          ) : null}
        </button>
        {/* With a mouse it shows up only on the marked row; a finger has nothing to hover with and sees it always. */}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hover:text-foreground pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-data-marked:opacity-100 pointer-fine:focus-visible:opacity-100"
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
    const itemKey = `rem:${place.id || `${place.lat}-${place.lon}`}`
    const { isActive, tint, onPointerMove } = markable(itemKey)

    return (
      <button
        key={itemKey}
        id={optionId(itemKey)}
        ref={registerOptionRef(itemKey)}
        type="button"
        role="option"
        aria-selected={isActive}
        className={cn(OPTION_CLASS, 'min-h-12', tint)}
        onPointerMove={onPointerMove}
        onClick={() => choosePlace(place)}
      >
        <IconMapPinFilled className="size-4.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <RowText name={formatPlaceName(place.name) || place.name} detail={placeSubtitle(place)} query={trimmedQuery} />
        {isActive ? <EnterHint /> : null}
      </button>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup
        ref={popupRef}
        // On a phone the keyboard would cover the saved places, which most visits are after. Not `autoFocus`: it takes the
        // focus before the dialog notes where to give it back.
        initialFocus={window.matchMedia('(pointer: fine)').matches ? searchRef : popupRef}
      >
        <DialogTitle className="sr-only">Výběr místa</DialogTitle>

        <div className="flex shrink-0 items-center gap-1 border-b border-border py-2 pr-2 pl-3 transition-colors duration-(--t-fast) ease-(--ease-out) focus-within:border-input sm:h-14 sm:py-0 sm:pr-3 sm:pl-5">
          <div className="flex h-10 min-w-0 flex-1 items-center gap-3 max-sm:rounded-lg max-sm:bg-foreground/7 max-sm:pr-1 max-sm:pl-3">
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
              className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
            />
            {query ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="motion-fade text-muted-foreground hover:text-foreground"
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
          </div>
          <DialogClose render={<Button type="button" variant="ghost" className="px-2.5 sm:h-8 sm:text-muted-foreground sm:hover:text-foreground" />}>
            Zavřít
          </DialogClose>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto [@media(min-height:30rem)]:min-h-56 overscroll-contain p-2 [scrollbar-color:var(--input)_transparent] [scrollbar-width:thin]">
          {gpsError ? <Notice variant="error">{gpsError}</Notice> : null}
          {gpsNotice && !gpsError ? <Notice variant="warning">{gpsNotice}</Notice> : null}
          {error ? <Notice variant="error">{`Hledání se nepodařilo. ${error}`}</Notice> : null}

          <div id="location-suggestions" role="listbox" aria-label="Místa">
            {trimmedQuery ? null : renderLocateRow()}

            {hasSavedSection ? (
              <div role="group" aria-label="Uložená místa">
                <GroupLabel>Uložená místa</GroupLabel>
                <div className="space-y-0.5">{visibleFavorites.map(renderFavoriteRow)}</div>
              </div>
            ) : !trimmedQuery ? (
              <Hint title="Zatím nic uloženého">Vyhledané místo se po výběru uloží samo.</Hint>
            ) : null}

            {hasRemoteSection ? (
              <div role="group" aria-label="Návrhy" className="motion-fade">
                <GroupLabel note={loading ? 'Hledám…' : null}>Návrhy</GroupLabel>
                {remoteSuggestions.length > 0 ? (
                  <div className="space-y-0.5">{remoteSuggestions.map(renderRemoteRow)}</div>
                ) : null}
              </div>
            ) : null}

            {trimmedQuery.length === 1 && !hasSavedSection ? <Hint>Napiš alespoň 2 znaky pro vyhledání.</Hint> : null}

            {showEmptySearch ? <Hint title="Nic nenalezeno">Zkus kratší název nebo bez přívlastků.</Hint> : null}
          </div>

          {apiKeyProvidersEnabled ? (
            <section className="mt-2 border-t border-border px-3 pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">Historie (Meteostat)</h3>
                {meteostat.loading ? <span className="text-xs text-muted-foreground">Načítání…</span> : null}
              </div>
              {meteostat.data?.disabled ? (
                <p className="text-xs text-muted-foreground">
                  Meteostat je zapnutý flagem, ale na serveru chybí <code>METEOSTAT_KEY</code>.
                </p>
              ) : null}
              {meteostat.error ? <Notice variant="error">{meteostat.error}</Notice> : null}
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

        <PickerFooter />
      </DialogPopup>
    </Dialog>
  )
}
