import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { MapPin, RefreshCw, Umbrella, UmbrellaOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EARLY_HERO } from '@/lib/earlyHero';
import { cn } from '@/lib/utils';
import { FieldSources, type FieldSourceEntry } from './FieldSources';
import { HeroLandscape } from './HeroLandscape';
import { NextHoursSkeleton } from './NextHours';
import { QuietLines } from './QuietLines';
import { icons, type WeatherIconProps } from './WeatherIcons';
import { useUiStore } from '../store/uiStore';
import { useWeatherStore } from '../store/weatherStore';
import { formatDegrees, formatPlaceName, formatTemperature } from '../utils/formatters';
import { isAutoLocation, isPreciseLocation } from '../utils/locationPolicy';
import type { QuietLine } from '../utils/quietLines';
import type { RainOutlook } from '../utils/rainOutlook';
import { sunElevation } from '../utils/sunElevation';
import { HERO_IMAGE_SIZES, heroImageSources } from '../utils/wikimediaThumb';

function CreditLine({ image, credit }) {
  if (!credit) return null;
  const text = String(credit || '')
    .replace(/\s+/g, ' ')
    .trim();

  return (
    <a
      className="absolute top-0 right-0 z-1 max-w-[min(70%,18rem)] rounded-bl-xl bg-black/60 px-3 py-1.5 text-[0.6875rem] leading-snug text-white/90 no-underline hover:underline hover:underline-offset-2 lg:right-auto lg:left-0 lg:rounded-br-xl lg:rounded-bl-none"
      href={image.pageUrl || image.fileUrl}
      rel="noreferrer"
      target="_blank"
      title={text}
    >
      <span className="line-clamp-2 break-words">Foto: {text}</span>
    </a>
  );
}

/** 0 in daylight, 1 once the sun is 7° under the horizon. */
function darkness({ lat, lon }: { lat?: number; lon?: number }, now: number) {
  if (lat == null || lon == null) return 0;
  return Math.min(1, Math.max(0, (2 - sunElevation(now, lat, lon)) / 9));
}

type HeroImage = { imageUrl?: string; pageUrl?: string; fileUrl?: string } | null;

/** The photo; a drawn landscape where the place has none; plain dark while that is not known yet. */
function HeroPicture({ image, credit, location, now, clear }: {
  image?: HeroImage
  credit?: string | null
  location?: { lat?: number; lon?: number } | null
  now: number
  clear: boolean
}) {
  const night = darkness(location ?? {}, now);
  if (image?.imageUrl) return <HeroPhoto key={image.imageUrl} image={image} credit={credit} night={night} />;
  return image === null ? <HeroLandscape clear={clear} night={night} /> : null;
}

/** Photos that have faded in already, on this or another page. */
const seenPhotos = new Set<string>();

/**
 * Fades in only once fully decoded, so a half-loaded photo or the previous place's is never visible. A photo that was
 * on screen a moment ago is there at once, because each return to the page starts it anew.
 */
function HeroPhoto({ image, credit, night }) {
  const [wasSeen] = useState(() => seenPhotos.has(image.imageUrl));
  const [loaded, setLoaded] = useState(wasSeen);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const { src, srcSet } = heroImageSources(image);

  // A cached image can finish before React attaches onLoad.
  useEffect(() => {
    if (imageRef.current?.complete && imageRef.current.naturalWidth > 0) setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) seenPhotos.add(image.imageUrl);
  }, [loaded, image.imageUrl]);

  return (
    <>
      <img
        ref={imageRef}
        // Before src: React sets attributes in this order, and some browsers start fetching on src.
        sizes={HERO_IMAGE_SIZES}
        srcSet={thumbnailFailed ? undefined : srcSet}
        src={src}
        alt=""
        decoding={wasSeen ? 'sync' : 'async'}
        fetchPriority="high"
        onLoad={() => setLoaded(true)}
        onError={() => setThumbnailFailed(true)}
        className={cn(
          'pointer-events-none absolute inset-0 z-0 size-full object-cover object-center transition-opacity duration-300',
          loaded ? 'opacity-100' : 'opacity-0',
        )}
      />
      {/* Every photo was taken by day. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 bg-[#070c22]" style={{ opacity: night * 0.55 }} />
      {loaded ? <CreditLine credit={credit} image={image} /> : null}
    </>
  );
}

function coarseFixLabel(accuracyMeters) {
  return accuracyMeters >= 1000 ? `± ${Math.round(accuracyMeters / 1000)} km` : null;
}

function locationPrecisionLabel(location, locating) {
  if (!location) return null;
  if (isPreciseLocation(location) && isAutoLocation(location)) return coarseFixLabel(location.accuracyMeters);
  if (!isAutoLocation(location)) return null;
  return locating ? 'Zpřesňování polohy…' : 'Přibližná poloha';
}

/** From `lg` on the photo fills the whole hero, with the weather of now on its left and the panel lying on its right. */
const SHELL_CLASS = 'relative isolate overflow-hidden rounded-2xl border border-border bg-card lg:grid lg:grid-cols-[5fr_8fr]';
const PHOTO_CLASS =
  'relative flex min-h-56 flex-col justify-end bg-[linear-gradient(150deg,var(--card)_0%,var(--app-bg)_50%,var(--card)_100%)] sm:min-h-72 lg:static lg:bg-none';
const PHOTO_TEXT_CLASS = 'relative z-1 flex flex-col px-4 pt-14 pb-3 sm:px-6 lg:pb-5';
/**
 * Dark enough for white text on a white photo (WCAG AA): 3:1 from the first line of the name, 4.5:1 for the small
 * line at the bottom. It belongs to the text and not to the photo, because a name of two lines starts higher.
 */
const SCRIM_CLASS =
  'pointer-events-none absolute inset-0 -z-1 [--scrim-end:var(--card)] bg-[linear-gradient(180deg,transparent,rgb(0_0_0/0.47)_3.5rem,rgb(0_0_0/0.62)_calc(100%-3.5rem),var(--scrim-end))] lg:w-screen lg:[--scrim-end:rgb(0_0_0/0.7)]';
const PLACE_NAME_CLASS =
  'min-w-0 text-[clamp(1.375rem,3.5vw,2rem)] font-bold leading-tight tracking-tight text-white [text-shadow:0_1px_12px_rgb(0_0_0/0.45)]';
/** Moved left by the empty space in front of a digit of this size, so it lines up with the name. */
const TEMPERATURE_CLASS =
  '-ml-[0.045em] font-temperature text-[clamp(5rem,14vw,7rem)] font-semibold leading-[0.95] tracking-[-0.055em] text-white tabular-nums [font-synthesis:none] [text-shadow:0_2px_24px_rgb(0_0_0/0.35)]';
const ICON_SIZE_CLASS = 'size-[clamp(5rem,14vw,7rem)]';
/** Room for two lines on a phone, so the page does not jump when the sentences replace their placeholder. */
const SENTENCES_CLASS = 'flex min-h-18 flex-col justify-center gap-1 py-2 sm:max-lg:min-h-13';
const PANEL_CLASS =
  'relative px-4 pb-3 sm:px-6 sm:pb-4 lg:z-1 lg:m-4 lg:ml-0 lg:rounded-xl lg:bg-card/92 lg:px-4 lg:backdrop-blur-xl';

function HeroFrame({ children, ...props }: { children: ReactNode } & React.ComponentProps<'section'>) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8">
      <section className={SHELL_CLASS} {...props}>
        {children}
      </section>
    </div>
  );
}

function PlaceName({ placeName, children }: { placeName: string; children?: ReactNode }) {
  const openLocationPicker = useUiStore((state) => state.openLocationPicker);

  return (
    // Above the temperature, whose tall line would take the lower part of the button away from the finger.
    <div className="relative z-1 flex min-w-0 items-center gap-2">
      <h1 className={PLACE_NAME_CLASS}>
        <button
          type="button"
          onClick={openLocationPicker}
          aria-haspopup="dialog"
          className="group -mx-2 min-h-11 max-w-[calc(100%+--spacing(4))] rounded-lg px-2 text-left text-balance break-words transition-colors hover:bg-white/15 active:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          {placeName}
          {'\u00a0'}
          <MapPin
            className="mb-1 inline size-5 text-white/80 transition-colors group-hover:text-white sm:size-6"
            aria-hidden="true"
            strokeWidth={2.25}
          />
          <span className="sr-only">Změnit místo</span>
        </button>
      </h1>
      {children}
    </div>
  );
}

/** See-through, unlike the shared Skeleton, because it lies over the photo. */
function Placeholder({ className }: { className: string }) {
  return <div className={cn('animate-pulse rounded-md bg-white/15', className)} aria-hidden="true" />;
}

/**
 * A placeholder until the head script writes into it (src/lib/earlyHero.ts), which happens before React runs.
 * React leaves the content alone, because it is not told about any.
 */
function EarlyText({ id, className }: { id: string; className: string }) {
  return (
    <p
      id={id}
      className={cn('empty:animate-pulse empty:rounded-md empty:bg-white/15', className)}
      dangerouslySetInnerHTML={{ __html: '' }}
      suppressHydrationWarning
    />
  );
}

/** `isEarly` until React knows the place: so long the head script may write into it. */
export function CurrentWeatherSkeleton({ isEarly = false }: { isEarly?: boolean }) {
  return (
    <>
      <div className="flex items-end justify-between gap-4 sm:justify-start sm:gap-8">
        {isEarly ? (
          <EarlyText id={EARLY_HERO.temperature} className={cn(TEMPERATURE_CLASS, 'empty:h-[calc(clamp(5rem,14vw,7rem)*0.95)] empty:w-32 sm:empty:w-44')} />
        ) : (
          <Placeholder className="h-[calc(clamp(5rem,14vw,7rem)*0.95)] w-32 sm:w-44" />
        )}
        <Placeholder className={cn(ICON_SIZE_CLASS, 'shrink-0 rounded-full')} />
      </div>
      {isEarly ? (
        <EarlyText id={EARLY_HERO.note} className="mt-1.5 h-7 text-lg font-semibold text-white empty:w-48 [text-shadow:0_1px_8px_rgb(0_0_0/0.6)]" />
      ) : (
        <Placeholder className="mt-1.5 h-7 w-48" />
      )}
    </>
  );
}

export function HeroPanelSkeleton() {
  return (
    <div className={PANEL_CLASS}>
      <div className={SENTENCES_CLASS}>
        <Placeholder className="h-6 w-64 max-w-full" />
      </div>
      <NextHoursSkeleton />
    </div>
  );
}

/** Nothing to show for this place: say why and offer the one thing that helps. */
export function HeroError({ message, onRetry }: { message: string; onRetry: () => Promise<unknown> }) {
  const [retrying, setRetrying] = useState(false);

  async function retry() {
    setRetrying(true);
    await onRetry();
    setRetrying(false);
  }

  return (
    <div className={cn(PANEL_CLASS, 'flex flex-col items-start justify-center gap-4 pt-3 lg:min-h-72 lg:px-6')} role="alert">
      <div className="flex items-center gap-4">
        <icons.unknown className="size-16 shrink-0" aria-hidden="true" />
        <div>
          <p className="text-lg font-semibold">Počasí se nepodařilo načíst</p>
          <p className="mt-1 text-sm text-muted-foreground">{message}</p>
        </div>
      </div>
      <Button type="button" size="xl" onClick={() => void retry()} loading={retrying}>
        <RefreshCw aria-hidden="true" />
        Zkusit znovu
      </Button>
    </div>
  );
}

function SourceRow({ label, sources }: { label: string; sources?: FieldSourceEntry[] | null }) {
  if (!sources?.length) return null;
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      {label}
      <FieldSources label={label} formatValue={formatTemperature} sources={sources} />
    </div>
  );
}

function RainLine({ outlook }: { outlook: RainOutlook }) {
  const Icon = outlook.wet ? Umbrella : UmbrellaOff;
  return (
    <p className="flex items-center gap-2.5 text-lg font-medium leading-snug text-pretty">
      <Icon className={cn('size-5 shrink-0', outlook.wet && !outlook.unsure ? 'text-info' : 'text-muted-foreground')} aria-hidden="true" />
      {outlook.text}
    </p>
  );
}

/** Rolls the number in when an update or another place changes it, never when it first appears. */
function CurrentTemperature({ temperature }: { temperature?: number | null }) {
  const text = formatDegrees(temperature);
  const [shown, setShown] = useState({ text, temperature, change: 0 });
  if (text !== shown.text) {
    setShown({ text, temperature, change: temperature == null || shown.temperature == null ? 0 : Math.sign(temperature - shown.temperature) });
  }
  const { change } = shown;

  return (
    <p key={text} className={cn(TEMPERATURE_CLASS, change && 'anim-temperature')} style={{ '--change': change } as CSSProperties}>
      <span className="sr-only">Teď </span>
      {text}
    </p>
  );
}

export function CurrentWeather({ info, temperature, feelsLike, tempMax, tempMin }: {
  /** `calm` lets the icon smirk. */
  info: { label: string; calm: boolean; Icon: React.ComponentType<WeatherIconProps> }
  temperature?: number | null
  /** Null when it is the temperature itself. */
  feelsLike?: number | null
  tempMax?: number | null
  tempMin?: number | null
}) {
  const WeatherIcon = info.Icon;

  return (
    <>
      <div className="flex items-end justify-between gap-4 text-white sm:justify-start sm:gap-8">
        <CurrentTemperature temperature={temperature} />
        <WeatherIcon
          face={info.calm}
          aria-hidden="true"
          className={cn(ICON_SIZE_CLASS, 'shrink-0 drop-shadow-[0_2px_12px_rgb(0_0_0/0.35)]')}
        />
      </div>

      <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-6 text-white sm:justify-start [text-shadow:0_1px_8px_rgb(0_0_0/0.6)]">
        <p className="text-lg font-semibold">
          {info.label}
          {feelsLike == null ? null : <span className="font-normal">, pocitově {formatDegrees(feelsLike)}</span>}
        </p>
        <p className="text-base tabular-nums">
          <span className="sr-only">V dalších 24 hodinách nejvýš </span>
          <span aria-hidden="true">↑ </span>
          {formatDegrees(tempMax)}
          <span className="sr-only">, nejníž </span>
          <span aria-hidden="true" className="ml-2.5">↓ </span>
          {formatDegrees(tempMin)}
        </p>
      </div>
    </>
  );
}

/** Whether it will rain, and the next 24 hours. */
export function HeroPanel({ warnings = null, outlook, quietLines = [], temperatureSources = null, feelsLikeSources = null, children }: {
  /** The first thing under the current weather. */
  warnings?: ReactNode
  outlook?: RainOutlook | null
  quietLines?: QuietLine[]
  temperatureSources?: FieldSourceEntry[] | null
  feelsLikeSources?: FieldSourceEntry[] | null
  children?: ReactNode
}) {
  return (
    <div className={PANEL_CLASS}>
      {warnings}
      {outlook || quietLines.length ? (
        <div className={SENTENCES_CLASS}>
          {outlook ? <RainLine outlook={outlook} /> : null}
          <QuietLines lines={quietLines} />
        </div>
      ) : null}
      {children}
      {temperatureSources?.length || feelsLikeSources?.length ? (
        <div className="mt-2 flex flex-wrap gap-x-6">
          <SourceRow label="Teplota" sources={temperatureSources} />
          <SourceRow label="Pocitová teplota" sources={feelsLikeSources} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The place with its photo, known before the weather is, and room for whatever the page has to say about it. One
 * component for every state of the page: a hero of its own for each would take the place name away in the moment when
 * the closing dialog gives the keyboard focus back to it.
 */
export default function WeatherHero({ location, image, credit, now, clear, state, staleNote = null, current, children }: {
  /** Null until the saved place has been read. */
  location?: any
  /** Null when the place has none, undefined until that is known. */
  image?: HeroImage
  credit?: string | null
  now: number
  /** The sky of the landscape that stands in for a missing photo. */
  clear: boolean
  state: 'loading' | 'failed' | 'ready'
  /** Set when the last request failed: what these saved numbers are and when they were made. */
  staleNote?: string | null
  /** Under the place name, over the photo. */
  current?: ReactNode
  children?: ReactNode
}) {
  const locating = useWeatherStore((store) => store.locating);
  const placeName = formatPlaceName(location?.name) || 'Vybraná poloha';
  const precisionLabel = state === 'ready' ? locationPrecisionLabel(location, locating) : null;
  const isLoading = state === 'loading';

  return (
    <HeroFrame aria-busy={isLoading || undefined} aria-label={isLoading ? 'Načítání aktuálního počasí' : `Počasí pro ${placeName}`}>
      <div className={PHOTO_CLASS}>
        <HeroPicture image={image} credit={credit} location={location} now={now} clear={clear} />
        <div className={PHOTO_TEXT_CLASS}>
          {image === undefined ? null : <div className={SCRIM_CLASS} aria-hidden="true" />}
          {location ? (
            <PlaceName placeName={placeName}>
              {staleNote ? <Badge variant="warning" className="bg-black/60! text-warning-foreground">{staleNote}</Badge> : null}
              {precisionLabel ? (
                <span className="shrink-0 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white/90">
                  {precisionLabel}
                </span>
              ) : null}
            </PlaceName>
          ) : (
            <div className="flex min-h-11 items-center">
              <EarlyText id={EARLY_HERO.place} className={cn(PLACE_NAME_CLASS, 'empty:h-7 empty:w-40 sm:empty:w-52')} />
            </div>
          )}
          {current}
        </div>
      </div>
      {children}
    </HeroFrame>
  );
}
