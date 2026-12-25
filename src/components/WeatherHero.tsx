import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MapPin, RefreshCw, Umbrella, UmbrellaOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FieldSources, type FieldSourceEntry } from './FieldSources';
import { NextHoursSkeleton } from './NextHours';
import { useUiStore } from '../store/uiStore';
import { useWeatherStore } from '../store/weatherStore';
import { formatClock, formatDegrees, formatPlaceName, formatTemperature } from '../utils/formatters';
import { isAutoLocation, isPreciseLocation } from '../utils/locationPolicy';
import type { RainOutlook } from '../utils/rainOutlook';
import { HERO_IMAGE_SIZES, heroImageSources } from '../utils/wikimediaThumb';

function CreditLine({ image, credit }) {
  if (!credit) return null;
  const text = String(credit || '')
    .replace(/\s+/g, ' ')
    .trim();

  return (
    <a
      className="absolute top-2.5 right-2.5 z-1 max-w-[min(70%,18rem)] rounded-md bg-black/60 px-1.5 py-1 text-[0.6875rem] leading-snug text-white/90 no-underline hover:underline hover:underline-offset-2 sm:top-3 sm:right-3"
      href={image.pageUrl || image.fileUrl}
      rel="noreferrer"
      target="_blank"
      title={text}
    >
      <span className="line-clamp-2 break-words">Foto: {text}</span>
    </a>
  );
}

/** Fades in only once fully decoded, so a half-loaded photo or the previous place's is never visible. */
function HeroPhoto({ image, credit }) {
  const [loaded, setLoaded] = useState(false);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const { src, srcSet } = heroImageSources(image);

  // A cached image can finish before React attaches onLoad.
  useEffect(() => {
    if (imageRef.current?.complete && imageRef.current.naturalWidth > 0) setLoaded(true);
  }, []);

  return (
    <>
      <img
        ref={imageRef}
        // Before src: React sets attributes in this order, and some browsers start fetching on src.
        sizes={HERO_IMAGE_SIZES}
        srcSet={thumbnailFailed ? undefined : srcSet}
        src={src}
        alt=""
        decoding="async"
        fetchPriority="high"
        onLoad={() => setLoaded(true)}
        onError={() => setThumbnailFailed(true)}
        className={cn(
          'pointer-events-none absolute inset-0 z-0 size-full object-cover object-center transition-opacity duration-300',
          loaded ? 'opacity-100' : 'opacity-0',
        )}
      />
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-0 z-0 bg-[linear-gradient(180deg,rgb(0_0_0/0.1)_0%,rgb(0_0_0/0.3)_35%,rgb(0_0_0/0.72)_75%,var(--card)_100%)] transition-opacity duration-300',
          loaded ? 'opacity-100' : 'opacity-0',
        )}
      />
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

const SHELL_CLASS = 'relative isolate overflow-hidden rounded-2xl border border-border bg-card';
const PHOTO_CLASS =
  'relative flex min-h-56 flex-col justify-end bg-[linear-gradient(150deg,var(--card)_0%,var(--app-bg)_50%,var(--card)_100%)] sm:min-h-72 lg:min-h-80';
const PHOTO_TEXT_CLASS = 'relative z-1 flex flex-col px-4 pt-14 pb-3 sm:px-6 lg:px-8';
/** Room for two lines on a phone, so the page does not jump when the sentence replaces its placeholder. */
const RAIN_LINE_CLASS = 'flex min-h-18 items-center py-2 sm:min-h-13';
const PANEL_CLASS = 'relative px-4 pb-3 sm:px-6 sm:pb-4 lg:px-8';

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
    <div className="flex min-w-0 items-center gap-2">
      <h1 className="min-w-0 text-[clamp(1.375rem,3.5vw,2rem)] font-bold leading-tight tracking-tight text-white [text-shadow:0_2px_12px_rgb(0_0_0/0.55)]">
        <button
          type="button"
          onClick={openLocationPicker}
          aria-haspopup="dialog"
          className="group min-h-11 max-w-full rounded-lg text-left text-balance break-words transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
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

/** The place and its photo are known before the weather is, so only the numbers are placeholders. */
export function WeatherHeroSkeleton({ location = null, image = null, credit = null }: { location?: any; image?: any; credit?: string | null }) {
  return (
    <HeroFrame aria-busy="true" aria-label="Načítání aktuálního počasí">
      <div className={PHOTO_CLASS}>
        {image?.imageUrl ? <HeroPhoto key={image.imageUrl} image={image} credit={credit} /> : null}
        <div className={PHOTO_TEXT_CLASS}>
          {location ? (
            <PlaceName placeName={formatPlaceName(location.name)} />
          ) : (
            <Placeholder className="my-2 h-7 w-40 sm:w-52" />
          )}
          <div className="flex items-end justify-between gap-4">
            <Placeholder className="h-[clamp(4rem,13vw,6.5rem)] w-32 sm:w-44" />
            <Placeholder className="size-16 shrink-0 rounded-full sm:size-24" />
          </div>
          <Placeholder className="mt-1.5 h-7 w-48" />
        </div>
      </div>
      <div className={PANEL_CLASS}>
        <div className={RAIN_LINE_CLASS}>
          <Placeholder className="h-6 w-64 max-w-full" />
        </div>
        <NextHoursSkeleton />
      </div>
    </HeroFrame>
  );
}

/** Nothing to show for this place: say why and offer the one thing that helps. */
export function WeatherHeroError({ location, image, credit, message, onRetry }: {
  location?: any
  image?: any
  credit?: string | null
  message: string
  onRetry: () => Promise<unknown>
}) {
  const [retrying, setRetrying] = useState(false);
  const placeName = formatPlaceName(location?.name) || 'Vybraná poloha';

  async function retry() {
    setRetrying(true);
    await onRetry();
    setRetrying(false);
  }

  return (
    <HeroFrame aria-label={`Počasí pro ${placeName}`}>
      <div className={PHOTO_CLASS}>
        {image?.imageUrl ? <HeroPhoto key={image.imageUrl} image={image} credit={credit} /> : null}
        <div className={PHOTO_TEXT_CLASS}>
          <PlaceName placeName={placeName} />
        </div>
      </div>
      <div className={cn(PANEL_CLASS, 'flex flex-col items-start gap-3 pt-3')} role="alert">
        <div>
          <p className="text-lg font-semibold">Počasí se nepodařilo načíst</p>
          <p className="mt-1 text-sm text-muted-foreground">{message}</p>
        </div>
        <Button type="button" size="xl" onClick={() => void retry()} loading={retrying}>
          <RefreshCw aria-hidden="true" />
          Zkusit znovu
        </Button>
      </div>
    </HeroFrame>
  );
}

function SourceRow({ label, sources }: { label: string; sources?: FieldSourceEntry[] | null }) {
  if (!sources?.length) return null;
  return (
    <div className="mt-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <FieldSources formatValue={formatTemperature} sources={sources} />
    </div>
  );
}

function RainLine({ outlook }: { outlook: RainOutlook }) {
  const Icon = outlook.wet ? Umbrella : UmbrellaOff;
  return (
    <p className={cn(RAIN_LINE_CLASS, 'gap-2.5 text-lg font-medium leading-snug text-pretty')}>
      <Icon className={cn('size-5 shrink-0', outlook.wet && !outlook.unsure ? 'text-info' : 'text-muted-foreground')} aria-hidden="true" />
      {outlook.text}
    </p>
  );
}

/** Now, whether it will rain, and the next 24 hours: everything most visits are about. */
export default function WeatherHero({
  location,
  info,
  temperature,
  apparentTemperature,
  tempMax,
  tempMin,
  outlook,
  image,
  credit,
  staleSince = null,
  temperatureSources = null,
  apparentTemperatureSources = null,
  children,
}: {
  location?: any
  info: { label: string; Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }> }
  temperature?: number | null
  apparentTemperature?: number | null
  tempMax?: number | null
  tempMin?: number | null
  outlook?: RainOutlook | null
  image?: any
  credit?: string | null
  /** Set when the last request failed and these are saved numbers. */
  staleSince?: string | null
  temperatureSources?: FieldSourceEntry[] | null
  apparentTemperatureSources?: FieldSourceEntry[] | null
  children?: ReactNode
}) {
  const locating = useWeatherStore((state) => state.locating);
  const placeName = formatPlaceName(location?.name) || 'Vybraná poloha';
  const precisionLabel = locationPrecisionLabel(location, locating);
  const WeatherIcon = info.Icon;
  const feelsDifferent =
    apparentTemperature != null && temperature != null && Math.round(apparentTemperature) !== Math.round(temperature);

  return (
    <HeroFrame aria-label={`Počasí pro ${placeName}`}>
      <div className={PHOTO_CLASS}>
        {image?.imageUrl ? <HeroPhoto key={image.imageUrl} image={image} credit={credit} /> : null}
        <div className={PHOTO_TEXT_CLASS}>
          <PlaceName placeName={placeName}>
            {staleSince ? <Badge variant="warning" className="bg-black/60! text-warning-foreground">Data z {formatClock(staleSince)}</Badge> : null}
            {precisionLabel ? (
              <span className="shrink-0 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white/90">
                {precisionLabel}
              </span>
            ) : null}
          </PlaceName>

          <div className="flex items-end justify-between gap-4 text-white">
            <p className="text-[clamp(4rem,13vw,6.5rem)] font-bold leading-none tracking-tighter tabular-nums [text-shadow:0_4px_24px_rgb(0_0_0/0.5)]">
              <span className="sr-only">Teď </span>
              {formatDegrees(temperature)}
            </p>
            <WeatherIcon
              aria-hidden="true"
              className="size-[clamp(4.5rem,12vw,7rem)] shrink-0 drop-shadow-[0_4px_20px_rgb(0_0_0/0.5)]"
            />
          </div>

          <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.6)]">
            <p className="text-lg font-semibold">
              {info.label}
              {feelsDifferent ? <span className="font-normal">, pocitově {formatDegrees(apparentTemperature)}</span> : null}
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
        </div>
      </div>

      <div className={PANEL_CLASS}>
        {outlook ? <RainLine outlook={outlook} /> : null}
        {children}
        <SourceRow label="Zdroje teploty" sources={temperatureSources} />
        <SourceRow label="Zdroje pocitové teploty" sources={feelsDifferent ? apparentTemperatureSources : null} />
      </div>
    </HeroFrame>
  );
}
