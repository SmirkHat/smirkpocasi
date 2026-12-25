import { useState, type ReactNode } from 'react';
import { MapPin, RefreshCw, Umbrella, UmbrellaOff } from 'lucide-react';
import { FieldSources, type FieldSourceEntry } from './FieldSources';
import { QuietLines } from './QuietLines';
import { icons, type WeatherIconProps } from './WeatherIcons';
import { formatDegrees, formatTemperature } from '../utils/formatters';
import { photoCredit } from '../utils/photoCredit';
import type { QuietLine } from '../utils/quietLines';
import type { RainOutlook } from '../utils/rainOutlook';
import { PHOTO_SIZES, photoSources } from '../utils/wikimediaThumb';

export type HeroPhoto = {
  imageUrl?: string | null
  pageUrl?: string | null
  fileUrl?: string | null
  author?: string | null
  title?: string | null
  license?: string | null
  source?: string | null
  width?: number
} | null;

/** Blends a real photo of the place into the flat sky colour so text stays crisp at every temperature. */
function HeroBackdrop({ photo }: { photo?: HeroPhoto }) {
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [thumbnailFailedUrl, setThumbnailFailedUrl] = useState<string | null>(null);
  if (!photo?.imageUrl) return null;
  const { src, srcSet } = photoSources(photo);
  const loaded = loadedUrl === src;
  const credit = photoCredit(photo);

  return (
    <>
      <img
        key={src}
        sizes={PHOTO_SIZES}
        srcSet={thumbnailFailedUrl === src ? undefined : srcSet}
        src={src}
        alt=""
        aria-hidden="true"
        decoding="async"
        onLoad={() => setLoadedUrl(src)}
        onError={() => {
          if (thumbnailFailedUrl !== src) setThumbnailFailedUrl(src);
        }}
        className={
          loaded
            ? 'pointer-events-none absolute inset-0 z-0 size-full scale-100 object-cover object-center opacity-35 mix-blend-luminosity transition-[opacity,transform] duration-[420ms] ease-(--ease-out)'
            : 'pointer-events-none absolute inset-0 z-0 size-full scale-[1.02] object-cover object-center opacity-0 mix-blend-luminosity transition-[opacity,transform] duration-[420ms] ease-(--ease-out)'
        }
      />
      {loaded && credit ? (
        <a
          href={photo.pageUrl || photo.fileUrl || undefined}
          rel="noreferrer"
          target="_blank"
          className="motion-fade absolute top-2.5 right-3 z-2 max-w-[55%] truncate text-[0.6875rem] leading-tight text-(--sky-ink)/75 underline underline-offset-2 hover:text-(--sky-ink) lg:top-auto lg:right-4 lg:bottom-2 lg:max-w-[40%] lg:text-xs"
        >
          Foto: {credit}
        </a>
      ) : null}
    </>
  );
}

const TEMPERATURE_CLASS =
  '-ml-[0.045em] text-[clamp(6.5rem,28vw,9rem)] font-semibold leading-[0.9] tracking-[-0.04em] tabular-nums';
const ICON_SIZE_CLASS = 'size-[clamp(6.5rem,28vw,9rem)]';

/** Moved left by the empty space in front of a digit of this size, so it lines up with the name. */
function CurrentTemperature({ temperature }: { temperature: number | null }) {
  return (
    <p className={TEMPERATURE_CLASS}>
      {temperature === null ? '\u00a0' : <><span className="sr-only">Teď </span>{formatDegrees(temperature)}</>}
    </p>
  );
}

function RainLine({ outlook }: { outlook: RainOutlook }) {
  const Icon = outlook.wet ? Umbrella : UmbrellaOff;
  return (
    <p className="flex gap-2.5 text-lg font-semibold leading-snug text-pretty">
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      {outlook.text}
    </p>
  );
}

function SourceRow({ label, sources }: { label: string; sources?: FieldSourceEntry[] | null }) {
  if (!sources?.length) return null;
  return (
    <div className="flex items-center gap-2 text-sm">
      {label}
      <FieldSources label={label} formatValue={formatTemperature} sources={sources} />
    </div>
  );
}

/** Nothing to show for this place: say why and offer the one thing that helps. */
function HeroError({ message, onRetry }: { message: string; onRetry: () => Promise<unknown> }) {
  const [retrying, setRetrying] = useState(false);

  async function retry() {
    setRetrying(true);
    await onRetry();
    setRetrying(false);
  }

  return (
    <div role="alert" className="pt-6">
      <icons.unknown className="size-16" aria-hidden="true" />
      <p className="mt-3 text-2xl font-semibold">Počasí se nepodařilo načíst</p>
      <p className="mt-1">{message}</p>
      <button
        type="button"
        onClick={() => void retry()}
        disabled={retrying}
        className="mt-5 flex min-h-12 items-center gap-2 rounded-lg bg-(--sky-ink) px-5 font-semibold text-(--sky) disabled:opacity-60"
      >
        <RefreshCw className="size-5" aria-hidden="true" />
        {retrying ? 'Zkouším to znovu…' : 'Zkusit znovu'}
      </button>
    </div>
  );
}

/**
 * The top of the page on one flat colour, the colour of the temperature. Every state has the same shape, so numbers
 * change in their places and nothing moves: the lines are there before anything is known.
 */
export default function WeatherHero({
  placeName,
  onPickPlace,
  note = null,
  isWaiting = false,
  waitingText = '',
  failure = null,
  weather,
  outlook,
  quietLines = [],
  warnings = null,
  photo = null,
  temperatureSources = null,
  feelsLikeSources = null,
}: {
  /** Null until the visitor's place is known. */
  placeName: string | null
  onPickPlace?: () => void
  /** How good the numbers are, when they are not simply current. */
  note?: ReactNode
  /** Better numbers are on their way. */
  isWaiting?: boolean
  /** Stands for the name of the weather until there is one. */
  waitingText?: string
  failure?: { message: string; onRetry: () => Promise<unknown> } | null
  weather: {
    label: string
    /** Lets the icon smirk. */
    isCalm: boolean
    Icon: React.ComponentType<WeatherIconProps>
    temperature: number | null
    /** Null when it is the temperature itself. */
    feelsLike?: number | null
    tempMax?: number | null
    tempMin?: number | null
  }
  outlook?: RainOutlook | null
  quietLines?: QuietLine[]
  /** The first thing under the current weather. */
  warnings?: ReactNode
  photo?: HeroPhoto
  temperatureSources?: FieldSourceEntry[] | null
  feelsLikeSources?: FieldSourceEntry[] | null
}) {
  const { label, isCalm, Icon, temperature, feelsLike = null, tempMax, tempMin } = weather;
  const isKnown = temperature !== null;

  return (
    <section
      aria-label={placeName ? `Počasí pro ${placeName}` : 'Počasí'}
      aria-busy={isWaiting || undefined}
      className="on-sky relative isolate -mt-[env(safe-area-inset-top)] overflow-hidden bg-(--sky) pt-[env(safe-area-inset-top)] text-(--sky-ink) transition-[background-color,color] duration-(--t-slow) ease-(--ease-out)"
    >
      <HeroBackdrop photo={photo} />
      <div className="relative z-1 mx-auto w-full max-w-6xl px-4 pt-3 pb-5 sm:px-6 lg:px-8 lg:pt-4 lg:pb-8">
        <p className="min-h-5 text-sm font-medium" aria-live="polite">{note}</p>
        <h1 className="mt-1 text-[clamp(1.5rem,6vw,2.25rem)] leading-tight font-bold tracking-tight">
          <button
            type="button"
            onClick={onPickPlace}
            aria-haspopup="dialog"
            className="-mx-2 min-h-11 max-w-[calc(100%+--spacing(4))] rounded-lg px-2 text-left text-balance break-words transition-[background-color,transform] duration-(--t-fast) ease-(--ease-out) hover:bg-(--sky-ink)/12 active:scale-[0.985] active:bg-(--sky-ink)/20 focus-visible:outline-2 focus-visible:outline-(--sky-ink)"
          >
            {placeName ?? 'Tvoje poloha'}
            {'\u00a0'}
            <MapPin className="mb-1 inline size-5 sm:size-6" aria-hidden="true" strokeWidth={2.25} />
            <span className="sr-only">Změnit místo</span>
          </button>
        </h1>

        {failure ? (
          <HeroError {...failure} />
        ) : (
          <div className="lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-x-10">
            <div>
              <div className="flex items-end justify-between gap-4 sm:justify-start sm:gap-8">
                <CurrentTemperature temperature={temperature} />
                {isKnown ? <Icon face={isCalm} outlined aria-hidden="true" className={`${ICON_SIZE_CLASS} shrink-0`} /> : null}
              </div>
              <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-5 sm:justify-start">
                <p className="text-lg font-semibold">
                  {isKnown ? label : waitingText}
                  {feelsLike == null ? null : <span className="font-normal">, pocitově {formatDegrees(feelsLike)}</span>}
                </p>
                {isKnown ? (
                  <p className="text-lg tabular-nums">
                    <span className="sr-only">V dalších 24 hodinách nejvýš </span>
                    <span aria-hidden="true">↑ </span>
                    {formatDegrees(tempMax)}
                    <span className="sr-only">, nejníž </span>
                    <span aria-hidden="true" className="ml-2.5">↓ </span>
                    {formatDegrees(tempMin)}
                  </p>
                ) : null}
              </div>
            </div>
            {/* Room for two lines on a phone, so the page does not jump when the sentence comes. */}
            <div className="mt-4 flex min-h-13 max-w-xl flex-col gap-2 lg:mt-0 lg:justify-center lg:pb-1">
              {warnings}
              {outlook ? <RainLine outlook={outlook} /> : null}
              <QuietLines lines={quietLines} />
              {temperatureSources?.length || feelsLikeSources?.length ? (
                <div className="flex flex-wrap gap-x-6">
                  <SourceRow label="Teplota" sources={temperatureSources} />
                  <SourceRow label="Pocitová teplota" sources={feelsLikeSources} />
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
