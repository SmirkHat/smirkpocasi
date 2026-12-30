import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IconChevronDownFilled, IconRefresh, IconUmbrellaFilled, IconUmbrellaOff } from '@/components/ui/icons';
import { FieldSources, type FieldSourceEntry } from './FieldSources';
import { useReadingMotion } from './useReadingMotion';
import { QuietLines } from './QuietLines';
import { icons, type WeatherIconProps } from './WeatherIcons';
import { formatDegrees, formatTemperature } from '../utils/formatters';
import { HERO_TILE_SIZE, computeHeroTiles } from '../utils/heroTiles';
import type { QuietLine } from '../utils/quietLines';
import type { RainOutlook } from '../utils/rainOutlook';

/** Tall enough for a finger, although it looks like small print. */
const CREDIT_CLASS = 'pointer-events-auto inline-block py-2 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-(--sky-ink)';

export type HeroCoords = { lat: number; lon: number } | null;

/**
 * Renders aligned EPSG:3857 aerial/satellite tiles directly from coordinates (no Leaflet, no extra API call):
 * crisp ČÚZK orthophoto inside Czechia with Sentinel-2 underneath for seamless borders and worldwide coverage.
 *
 * The filter keeps the picture dark under light text and light under dark text, so the text has a contrast of 4.5:1 over
 * snow, desert and forest alike.
 */
function HeroBackdrop({ coords }: { coords?: HeroCoords }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [loadedUrls, setLoadedUrls] = useState<Set<string>>(() => new Set());
  const [failedUrls, setFailedUrls] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setSize((prev) =>
        Math.abs(prev.width - rect.width) > 32 || Math.abs(prev.height - rect.height) > 32
          ? { width: Math.ceil(rect.width), height: Math.ceil(rect.height) }
          : prev,
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const lat = coords?.lat;
  const lon = coords?.lon;
  const grid = useMemo(
    () => (lat != null && lon != null ? computeHeroTiles(lat, lon, size.width, size.height) : null),
    [lat, lon, size.width, size.height],
  );

  // Reveal one continuous photograph, even when individual tiles arrive out of order.
  const ready = grid?.tiles.every((tile) => loadedUrls.has(tile.url) || (tile.fallbackUrl && loadedUrls.has(tile.fallbackUrl)));

  const markLoaded = (url: string) =>
    setLoadedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });

  const markFailed = (url: string) =>
    setFailedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });

  return (
    <>
      <div
        ref={hostRef}
        aria-hidden="true"
        style={{ opacity: ready ? 'var(--photo-opacity)' : 0 }}
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden mix-blend-luminosity transition-opacity duration-[420ms] ease-(--ease-out) [filter:var(--photo-filter)]"
      >
        {grid
          ? grid.tiles.map((tile) => {
              const failed = failedUrls.has(tile.url);
              const fallbackUrl = tile.fallbackUrl;
              const posStyle = {
                left: `${tile.left}px`,
                top: `${tile.top}px`,
                width: `${HERO_TILE_SIZE}px`,
                height: `${HERO_TILE_SIZE}px`,
              };
              return (
                <div key={tile.key} className="absolute" style={posStyle}>
                  {fallbackUrl ? (
                    <img
                      src={fallbackUrl}
                      alt=""
                      decoding="async"
                      width={HERO_TILE_SIZE}
                      height={HERO_TILE_SIZE}
                      onLoad={() => markLoaded(fallbackUrl)}
                      className={
                        loadedUrls.has(fallbackUrl)
                          ? 'block size-full max-w-none opacity-100 transition-opacity duration-[420ms] ease-(--ease-out)'
                          : 'block size-full max-w-none opacity-0 transition-opacity duration-[420ms] ease-(--ease-out)'
                      }
                    />
                  ) : null}
                  {!failed ? (
                    <img
                      src={tile.url}
                      alt=""
                      decoding="async"
                      width={HERO_TILE_SIZE}
                      height={HERO_TILE_SIZE}
                      onLoad={() => markLoaded(tile.url)}
                      onError={() => markFailed(tile.url)}
                      className={
                        loadedUrls.has(tile.url)
                          ? 'absolute inset-0 block size-full max-w-none opacity-100 transition-opacity duration-[420ms] ease-(--ease-out)'
                          : 'absolute inset-0 block size-full max-w-none opacity-0 transition-opacity duration-[420ms] ease-(--ease-out)'
                      }
                    />
                  ) : null}
                </div>
              );
            })
          : null}
      </div>
      {grid && ready ? (
        <p className="motion-fade pointer-events-none absolute inset-x-0 bottom-0 z-2 mx-auto w-full max-w-6xl truncate px-4 text-right text-xs sm:px-6 lg:bottom-1 lg:px-8">
          {grid.isCzech ? (
            <>
              <a href="https://geoportal.cuzk.gov.cz/" rel="noreferrer" target="_blank" className={CREDIT_CLASS}>
                © ČÚZK
              </a>
              {' · '}
            </>
          ) : null}
          <a href="https://cloudless.eox.at" rel="noreferrer" target="_blank" className={CREDIT_CLASS}>
            {grid.isCzech ? 'Sentinel-2 (EOX)' : 'EOxCloudless · Copernicus Sentinel 2025'}
          </a>
        </p>
      ) : null}
    </>
  );
}

/** Moved left by most of the empty space in front of a digit of this size, so it lines up with the name. */
const TEMPERATURE_CLASS = '-ml-[0.03em] text-[clamp(5rem,28vw,8.5rem)] leading-[0.86] font-semibold tracking-[-0.03em]';
/** Its picture has empty space above and below, which would push the number away from the name. */
const ICON_CLASS = '-my-4 size-[clamp(5rem,28vw,8.5rem)] shrink-0';

function Degrees({ value }: { value?: number | null }) {
  const text = formatDegrees(value);
  return <span ref={useReadingMotion(text)} className="inline-block">{text}</span>;
}

function CurrentTemperature({ temperature }: { temperature: number | null }) {
  return (
    <p ref={useReadingMotion<HTMLParagraphElement>(temperature == null ? null : formatDegrees(temperature))} className={TEMPERATURE_CLASS}>
      {temperature === null ? (
        <span aria-hidden="true" className="block h-[0.86em] w-[0.96em] bg-[url('/logo.svg')] bg-contain bg-center bg-no-repeat" />
      ) : (
        <><span className="sr-only">Teď </span>{formatDegrees(temperature)}</>
      )}
    </p>
  );
}

type Update = { time: string; refresh?: () => Promise<unknown>; failed: boolean };

function RefreshWeather({ time, refresh, failed }: Update) {
  const [busy, setBusy] = useState(false);
  const label = busy ? 'Obnovuji počasí' : failed ? 'Obnovení se nezdařilo. Zkusit znovu' : 'Obnovit počasí';
  return (
    <button
      type="button"
      data-refresh=""
      aria-label={`${label}. Data z ${time}`}
      title={`${label} · data z ${time}`}
      aria-disabled={busy}
      onClick={async () => {
        if (busy || !refresh) return;
        setBusy(true);
        try {
          await refresh();
        } finally {
          setBusy(false);
        }
      }}
      className="-mr-2 flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-2 text-sm tabular-nums hover:bg-current/10 focus-visible:outline-2"
    >
      <span aria-live="polite" className="sr-only">{busy ? 'Obnovuji počasí' : failed ? 'Obnovení se nezdařilo' : 'Data z '}</span>
      {failed && !busy ? 'Zkusit znovu' : time}
      <IconRefresh className={busy ? 'size-4 motion-safe:animate-spin' : 'size-4'} aria-hidden="true" />
    </button>
  );
}

function RainLine({ outlook }: { outlook: RainOutlook }) {
  const Icon = outlook.wet ? IconUmbrellaFilled : IconUmbrellaOff;
  return (
    <p className="flex gap-2.5 text-lg leading-snug font-medium text-pretty">
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      {outlook.text}
    </p>
  );
}

/** `name` is the whole one, for the list that a tap opens and for a screen reader. */
function SourceRow({ label, name = label, sources }: { label: string; name?: string; sources?: FieldSourceEntry[] | null }) {
  if (!sources?.length) return null;
  return (
    <div className="flex items-center gap-2">
      {label}
      <FieldSources label={name} formatValue={formatTemperature} sources={sources} />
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
    <div role="alert" className="pt-3">
      <icons.unknown className="-ml-1.5 size-20" aria-hidden="true" />
      <p className="mt-4 text-2xl leading-tight font-semibold tracking-tight">Počasí se nepodařilo načíst</p>
      <p className="mt-1.5 max-w-md text-pretty">{message}</p>
      <button
        type="button"
        onClick={() => void retry()}
        disabled={retrying}
        className="mt-5 flex min-h-11 items-center gap-2 rounded-lg bg-(--sky-ink) px-4 font-semibold text-(--sky) hover:bg-(--sky-ink)/88 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sky-ink) disabled:opacity-60"
      >
        <IconRefresh stroke={2.25} className="size-5" aria-hidden="true" />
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
  update = null,
  note = null,
  isWaiting = false,
  waitingText = '',
  failure = null,
  weather,
  outlook,
  quietLines = [],
  warnings = null,
  coords = null,
  hasSourceRow = false,
  temperatureSources = null,
  feelsLikeSources = null,
}: {
  /** Null until the visitor's place is known. */
  placeName: string | null
  onPickPlace?: () => void
  /** How good the numbers are, when they are not simply current. */
  update?: Update | null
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
  coords?: HeroCoords
  /** Keeps the line of the sources free until they come. */
  hasSourceRow?: boolean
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
      <HeroBackdrop coords={isKnown ? coords : null} />
      <div className="relative z-1 mx-auto w-full max-w-6xl px-4 pt-3 pb-11 sm:px-6 lg:px-8 lg:pb-12">
        <p className="min-h-5 text-sm" aria-live="polite">{note}</p>
        {/* Above the number, whose glyphs are taller than its line and would take the taps. */}
        <div className="relative z-1 flex items-center justify-between gap-3">
          <h1 className="min-w-0 text-[clamp(1.375rem,5.6vw,1.75rem)] leading-tight font-semibold tracking-tight">
            <span className="sr-only">{placeName ? 'Počasí pro ' : 'Počasí · '}</span>
            <button
              type="button"
              onClick={onPickPlace}
              aria-haspopup="dialog"
              className="-mx-2 min-h-11 max-w-[calc(100%+--spacing(4))] rounded-lg px-2 py-1.5 text-left text-balance break-words hover:bg-(--sky-ink)/10 active:bg-(--sky-ink)/18 focus-visible:outline-2 focus-visible:outline-(--sky-ink)"
            >
              {placeName ?? 'Tvoje poloha'}
              {'\u00a0'}
              <span className="mb-1 ml-0.5 inline-flex size-6 items-center justify-center rounded-full bg-(--sky-ink)/16 align-middle" aria-hidden="true">
                <IconChevronDownFilled className="size-4" />
              </span>
              <span className="sr-only">Změnit místo</span>
            </button>
          </h1>
          {update ? <RefreshWeather key={placeName} {...update} /> : null}
        </div>

        {failure ? (
          <HeroError {...failure} />
        ) : (
          // The columns of the cards below, so that both halves stand on the same lines.
          <div className="mt-1 lg:grid lg:grid-cols-[7fr_5fr] lg:gap-x-4">
            <div className="sm:max-w-md">
              <div className="flex items-center justify-between gap-2">
                <CurrentTemperature temperature={temperature} />
                {isKnown ? <Icon face={isCalm} outlined aria-hidden="true" className={ICON_CLASS} /> : null}
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-4 text-lg leading-snug">
                <p className="min-w-0 font-semibold text-pretty">
                  {isKnown ? label : (
                    <span role="status" className="flex items-center gap-2 text-base font-medium">
                      {isWaiting ? <span aria-hidden="true" className="size-4 rounded-full border-2 border-current/25 border-t-current motion-safe:animate-spin" /> : null}
                      {waitingText}
                    </span>
                  )}
                  {feelsLike == null ? null : <span className="font-normal">, <span className="whitespace-nowrap">pocitově {formatDegrees(feelsLike)}</span></span>}
                </p>
                {isKnown ? (
                  <p className="flex shrink-0 gap-2.5 tabular-nums">
                    <span>
                      <span className="sr-only">V dalších 24 hodinách nejvýš </span>
                      <span aria-hidden="true">↑ </span>
                      <Degrees value={tempMax} />
                    </span>
                    <span>
                      <span className="sr-only">, nejníž </span>
                      <span aria-hidden="true">↓ </span>
                      <Degrees value={tempMin} />
                    </span>
                  </p>
                ) : null}
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-3 sm:max-w-xl lg:mt-1">
              <div className="flex min-h-6 flex-col gap-2.5">
                {!isKnown && isWaiting ? <span aria-hidden="true" className="my-1.5 h-3 w-3/4 rounded-full bg-current/8" /> : null}
                {warnings}
                {outlook ? <RainLine outlook={outlook} /> : null}
                <QuietLines lines={quietLines} />
              </div>
              {hasSourceRow ? (
                // On a wide screen its text stands on the line of the condition opposite.
                <div className="flex min-h-8 flex-wrap items-center gap-x-3 text-xs max-[22rem]:min-h-16 lg:mt-auto lg:-mb-1.25">
                  <SourceRow label="Teplota" sources={temperatureSources} />
                  <SourceRow label="Pocitová" name="Pocitová teplota" sources={feelsLikeSources} />
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
