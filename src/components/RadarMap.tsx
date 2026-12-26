import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconBoltFilled, IconCloudFilled, IconMapPinFilled, IconPlayerPauseFilled, IconPlayerPlayFilled } from '@/components/ui/icons';
import { CircleMarker, MapContainer, Pane, TileLayer, Tooltip, WMSTileLayer, useMap } from 'react-leaflet';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { BASEMAP } from '../config/basemap';
import { LIGHTNING_KEY } from '../config/lightning';
import { SMIRKHAT_RAINVIEWER_COLOR_SCHEME } from '../config/rainviewer';
import { RADAR_PAGE_ZOOM, RADAR_SOURCES, RADAR_SOURCE_KEY, RADAR_SOURCE_NAMES, RADAR_SOURCE_PURPOSES } from '../config/radar';
import { knownTimeZone } from '../hooks/useHomeBundle';
import { useLightning } from '../hooks/useLightning';
import { useNow } from '../hooks/useNow';
import { useRadarEstimate, useRadarFrames, useRadarPlayback } from '../hooks/useRadar';
import { useUiStore } from '../store/uiStore';
import { formatPlaceName, formatTime } from '../utils/formatters';
import { locationInChmiRadarCoverage } from '../utils/geo';
import { distanceWords, flashesAt, isInLightningArea, latestFlashNear } from '../utils/lightning';
import { createLightningPainter } from '../utils/lightningPainter';
import { frameAgeLabel, isForecast } from '../utils/radarFrames';
import { createRadarPainter } from '../utils/radarPainter';
import { useChartTheme } from './charts/chartTheme';
import { LightningLegend } from './LightningLegend';
import 'leaflet/dist/leaflet.css';

/** One radar pixel is about a kilometre wide; closer in, a single one would fill the screen and suggest precision. */
const MAP_MAX_ZOOM = 14;
/** Further out the world is smaller than the screen. */
const MAP_MIN_ZOOM = 4;

const saveData = () => Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData);
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Draws the radar into the map and reports which frames are ready to be shown. */
function RadarPicture({ frames, index, preload, lat, lon, now, onProgress }) {
  const map = useMap();
  const [painter, setPainter] = useState(null);
  const report = useRef(() => {});
  const shownOnce = useRef(false);

  useEffect(() => {
    const created = createRadarPainter(map, { lat, lon }, () => report.current());
    shownOnce.current = false;
    setPainter(created);
    return () => created.remove();
  }, [lat, lon, map]);

  useEffect(() => {
    if (!painter) return;
    const frame = frames[index] ?? null;
    // The picture the user waits for goes first and alone; the others in the order they will be played.
    const show = () => painter.show(frame, preload && shownOnce.current ? [...frames.slice(index + 1), ...frames.slice(0, index)] : []);
    report.current = () => {
      if (frame && !shownOnce.current && painter.status(frame) === 'ready') {
        shownOnce.current = true;
        if (preload) {
          show();
          return;
        }
      }
      onProgress({ statuses: Object.fromEntries(frames.map((entry) => [entry.id, painter.status(entry)])), snow: painter.showsSnow() });
    };
    show();
    // `now` makes the map ask again for pictures that failed a while ago.
  }, [frames, index, now, onProgress, painter, preload]);

  return null;
}

function LightningPicture({ flashes }) {
  const map = useMap();
  const [painter, setPainter] = useState(null);

  useEffect(() => {
    const created = createLightningPainter(map);
    setPainter(created);
    return () => created.remove();
  }, [map]);

  useEffect(() => painter?.show(flashes), [flashes, painter]);

  return null;
}

function Recenter({ center, zoom }) {
  const map = useMap();

  useEffect(() => {
    const [lat, lon] = center || [];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    map.stop();
    map.setView([lat, lon], zoom, { animate: false });
    const raf = window.requestAnimationFrame(() => {
      if (map.getContainer().isConnected) map.invalidateSize({ animate: false });
    });
    return () => {
      window.cancelAnimationFrame(raf);
      // Leaving the page removes the map before this runs, and stopping a removed map throws,
      // which takes the next page down with it.
      if (map.getContainer().isConnected) map.stop();
    };
  }, [center, map, zoom]);

  return null;
}

function LocationMarker({ position, label, interactive }) {
  const theme = useChartTheme();
  if (!Number.isFinite(position?.[0]) || !Number.isFinite(position?.[1])) return null;

  return (
    <CircleMarker
      center={position}
      interactive={interactive}
      pathOptions={{
        color: '#ffffff',
        weight: 2,
        fillColor: theme.primary,
        fillOpacity: 1,
      }}
      radius={8}
    >
      {label ? (
        <Tooltip direction="top" offset={[0, -8]} opacity={1} permanent={false}>
          {label}
        </Tooltip>
      ) : null}
    </CircleMarker>
  );
}

function statusLabel(frame, status, now) {
  if (status === 'loading') return 'načítání…';
  if (status === 'failed') return 'nenačteno';
  if (status === 'incomplete') return 'neúplné';
  return frameAgeLabel(frame, now);
}

function rememberSource(source) {
  try {
    localStorage.setItem(RADAR_SOURCE_KEY, source);
  } catch {
    // The choice then lasts only for this visit.
  }
}

function rememberedSource() {
  try {
    const stored = localStorage.getItem(RADAR_SOURCE_KEY);
    return RADAR_SOURCES.find((source) => source === stored) ?? 'librewxr';
  } catch {
    return 'librewxr';
  }
}

function rememberedLightning() {
  try {
    return localStorage.getItem(LIGHTNING_KEY) !== 'off';
  } catch {
    return true;
  }
}

function CreditLink({ href, title = undefined, children }) {
  return (
    <a className="py-1 underline underline-offset-2" href={href} rel="noreferrer" target="_blank" title={title}>
      {children}
    </a>
  );
}

function RadarAttribution({ source }) {
  return (
    <span className="flex flex-wrap gap-x-2 rounded-md leading-tight">
      {source === 'chmi' ? <span className="py-1">Radar ČHMÚ</span> : null}
      {source === 'rainviewer' ? <CreditLink href="https://www.rainviewer.com/">Radar RainViewer</CreditLink> : null}
      {source === 'librewxr' ? (
        <>
          <CreditLink href="https://librewxr.net/">Radar LibreWXR (librewxr.net)</CreditLink>
          <CreditLink
            href="https://github.com/JoshuaKimsey/LibreWXR#data-sources"
            title="EUMETNET OPERA, DPC, NOAA, ECMWF, DMI, DWD a další"
          >
            zdroje dat
          </CreditLink>
        </>
      ) : null}
      <CreditLink href="https://www.openstreetmap.org/copyright">© OpenStreetMap</CreditLink>
      {BASEMAP.isCarto ? <CreditLink href="https://carto.com/attributions">© CARTO</CreditLink> : null}
    </span>
  );
}

/** The colours the map is painted with, so that the legend cannot drift away from them. */
function legendColors(stops, fromDbz, toDbz) {
  return stops
    .filter(([dbz]) => dbz >= fromDbz && dbz <= toDbz)
    .map(([, red, green, blue]) => `rgb(${red} ${green} ${blue})`);
}

const RAIN_COLORS = legendColors(SMIRKHAT_RAINVIEWER_COLOR_SCHEME.stops, 5, 64);
const SNOW_COLORS = legendColors(SMIRKHAT_RAINVIEWER_COLOR_SCHEME.snowStops, 5, 45);

function LegendSwatches({ colors, className }: { colors: string[]; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('flex h-2', className)}>
      {colors.map((color) => <span key={color} className="flex-1" style={{ backgroundColor: color }} />)}
    </span>
  );
}

/** In the words of EUMETSAT's data policy, on a line of its own: next to the other credits it would take five. */
function LightningCredit({ newestMs }) {
  return (
    <p lang="en" className="self-start rounded-md bg-background px-1.5 text-xs leading-tight text-muted-foreground">
      <CreditLink href="https://user.eumetsat.int/data-access/eumetview">
        Contains modified EUMETSAT Meteosat data {new Date(newestMs).getUTCFullYear()}
      </CreditLink>
      , <CreditLink href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</CreditLink>
    </p>
  );
}

function RadarLegend({ source, snow, className = undefined, children = null }) {
  return (
    <div className={cn('flex items-end justify-between gap-2 text-xs text-muted-foreground', className)}>
      <RadarAttribution source={source} />
      <div className="flex shrink-0 flex-col items-end rounded-md py-1 leading-tight" aria-label="Legenda radaru">
        <span className="flex items-center gap-1">
          slabé
          <LegendSwatches colors={RAIN_COLORS} className="w-14" />
          silné
        </span>
        {snow ? (
          <span className="flex items-center gap-1">
            sníh
            <LegendSwatches colors={SNOW_COLORS} className="w-8" />
          </span>
        ) : null}
        {source === 'chmi' ? (
          <span className="flex items-center gap-1">
            <LegendSwatches colors={RAIN_COLORS} className="w-8 opacity-40" />
            nedopadá na zem
          </span>
        ) : null}
        {source === 'librewxr' ? null : (
          <span className="flex items-center gap-1">
            <span aria-hidden="true" className="size-2 rounded-xs bg-slate-400/40" />
            mimo dosah
          </span>
        )}
        {children}
      </div>
    </div>
  );
}

const EVERYTHING_LOADING = { statuses: {}, snow: false };

/** Without `fullscreen` it is a preview: a still map with a time slider, so a thumb scrolling the page is not caught by it. */
export default function RadarMap({ location, fullscreen = false }) {
  const openLocationPicker = useUiStore((state) => state.openLocationPicker);
  const placeName = formatPlaceName(location?.name) || location?.name || 'Vybrané místo';
  const lat = location?.lat || 50.0755;
  const lon = location?.lon || 14.4378;
  const center = useMemo((): [number, number] => [lat, lon], [lat, lon]);
  const initialZoom = fullscreen ? RADAR_PAGE_ZOOM : RADAR_PAGE_ZOOM - 1;
  const chmiAvailable = locationInChmiRadarCoverage(location);
  const available = { librewxr: true, chmi: chmiAvailable, rainviewer: true };

  const now = useNow();
  const [wanted, setWanted] = useState(rememberedSource);
  const [progress, setProgress] = useState(EVERYTHING_LOADING);
  const [touched, setTouched] = useState(false);
  const timeZone = useMemo(() => knownTimeZone({ lat, lon }), [lat, lon]);
  const [mapMotion] = useState(() => !prefersReducedMotion());
  const { radar, setRadar, failed, giveUpOn, retry } = useRadarFrames(wanted, available, now);

  const frames = useMemo(() => radar?.frames ?? [], [radar]);
  const statuses = useMemo(() => frames.map((frame) => progress.statuses[frame.id] ?? 'loading'), [frames, progress]);
  const { index, observationIndex, playing, setPlaying, select } = useRadarPlayback(frames, statuses);
  const activeFrame = frames[index];
  const source = radar?.source ?? wanted;
  const hasForecast = isForecast(frames.at(-1));
  const replaced = radar && radar.source !== wanted && available[wanted];
  // A device clock that runs behind would put the newest measurement into the future and call them all current.
  const clock = Math.max(now, frames[observationIndex]?.timeMs ?? 0);

  useRadarEstimate(radar, setRadar, statuses[index] === 'ready', { lat, lon });

  const [lightningOn, setLightningOn] = useState(rememberedLightning);
  const [lightningAsked, setLightningAsked] = useState(false);
  const [cloudsOn, setCloudsOn] = useState(false);
  const hasLightningPicture = isInLightningArea({ lat, lon });
  // After the radar itself: the flashes explain its picture and must not delay it.
  const { lightning, isMissing } = useLightning(
    fullscreen && lightningOn && hasLightningPicture && statuses.includes('ready'),
    now,
  );
  const flashes = useMemo(
    () => (lightning && activeFrame && !isForecast(activeFrame) ? flashesAt(lightning, activeFrame.timeMs) : []),
    [activeFrame, lightning],
  );
  const nearFlash = lightning && latestFlashNear(lightning, { lat, lon }, clock);

  const latestFailed = ['failed', 'incomplete'].includes(statuses[observationIndex]);
  useEffect(() => {
    if (radar && latestFailed && navigator.onLine) giveUpOn(radar.source);
  }, [giveUpOn, latestFailed, radar]);

  const onProgress = useCallback((next) => {
    setProgress((current) => {
      const ids = Object.keys(next.statuses);
      const unchanged =
        current.snow === next.snow &&
        ids.length === Object.keys(current.statuses).length &&
        ids.every((id) => current.statuses[id] === next.statuses[id]);
      return unchanged ? current : next;
    });
  }, []);

  const toggleLightning = () => {
    setLightningOn(!lightningOn);
    setLightningAsked(true);
    try {
      localStorage.setItem(LIGHTNING_KEY, lightningOn ? 'off' : 'on');
    } catch {
      // The choice then lasts only for this visit.
    }
  };

  const showFrame = (next) => {
    setTouched(true);
    setPlaying(false);
    select(next);
  };

  // At the bottom, next to the time: a thumb holding the phone does not reach the top of the map.
  const choices = (
    <div className="flex items-center justify-between gap-2">
      <Tabs
        value={source}
        onValueChange={(next) => {
          if (!available[next]) return;
          setPlaying(false);
          select(observationIndex);
          setRadar(null);
          setWanted(next);
          rememberSource(next);
          retry();
        }}
      >
        <TabsList className="border border-border bg-background" aria-label="Zdroj radaru">
          {RADAR_SOURCES.map((name) => (
            <TabsTab
              key={name}
              value={name}
              disabled={!available[name]}
              title={available[name] ? RADAR_SOURCE_PURPOSES[name].hint : 'Radary ČHMÚ vidí jen Česko a nejbližší okolí'}
              className="h-10 data-disabled:pointer-events-auto data-disabled:cursor-not-allowed sm:h-9"
            >
              {RADAR_SOURCE_PURPOSES[name].label}
            </TabsTab>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant={cloudsOn ? 'default' : 'ghost'}
          size="xl"
          className={cn('shrink-0 border px-3 text-sm', cloudsOn ? 'border-primary' : 'border-border bg-background')}
          onClick={() => setCloudsOn((value) => !value)}
          aria-pressed={cloudsOn}
          title="Živá oblačnost z družice Meteosat (EUMETSAT, CC BY 4.0)"
        >
          <IconCloudFilled aria-hidden="true" />
          <span className="max-sm:sr-only">Satelit</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xl"
          className="min-w-0 shrink border border-border bg-background px-3 text-base"
          onClick={openLocationPicker}
          aria-haspopup="dialog"
          aria-label={`Změnit místo: ${placeName}`}
        >
          <IconMapPinFilled aria-hidden="true" />
          <span className="truncate">{placeName}</span>
        </Button>
      </div>
    </div>
  );

  const map = (
    <div className={cn('motion-fade relative h-full w-full bg-[#0b0f14]', fullscreen && 'radar-fullscreen min-h-0 flex-1')}>
      <MapContainer
        center={center}
        zoom={initialZoom}
        minZoom={MAP_MIN_ZOOM}
        maxZoom={MAP_MAX_ZOOM}
        scrollWheelZoom={fullscreen}
        dragging
        touchZoom
        doubleClickZoom
        boxZoom
        keyboard={fullscreen}
        fadeAnimation={mapMotion}
        zoomAnimation={mapMotion}
        inertia={mapMotion}
        zoomControl={!fullscreen}
        attributionControl={false}
        className="leaflet-map h-full w-full bg-[#0b0f14]"
      >
        <Recenter center={center} zoom={initialZoom} />
        <TileLayer
          className={BASEMAP.className}
          url={BASEMAP.radarUrl}
          subdomains={BASEMAP.subdomains}
          maxNativeZoom={BASEMAP.maxNativeZoom}
          maxZoom={MAP_MAX_ZOOM}
        />
        {fullscreen && cloudsOn ? (
          <Pane name="satellite-clouds" style={{ zIndex: 350, pointerEvents: 'none' }}>
            <WMSTileLayer
              url="https://view.eumetsat.int/geoserver/wms"
              layers="mtg_fd:rgb_truecolour"
              format="image/png"
              transparent
              opacity={0.45}
              pane="satellite-clouds"
            />
          </Pane>
        ) : null}
        <RadarPicture
          frames={frames}
          index={index}
          preload={touched || (fullscreen && !saveData())}
          lat={lat}
          lon={lon}
          now={now}
          onProgress={onProgress}
        />
        {BASEMAP.labelsUrl ? (
          <Pane name="radar-labels" style={{ zIndex: 420, pointerEvents: 'none' }}>
            <TileLayer
              url={BASEMAP.labelsUrl}
              subdomains={BASEMAP.subdomains}
              maxNativeZoom={BASEMAP.maxNativeZoom}
              maxZoom={MAP_MAX_ZOOM}
              pane="radar-labels"
            />
          </Pane>
        ) : null}
        <LightningPicture flashes={flashes} />
        <Pane name="radar-pin" style={{ zIndex: 450 }}>
          <LocationMarker label={formatPlaceName(location?.name) || location?.name} position={center} interactive={fullscreen} />
        </Pane>
      </MapContainer>

      <div className="absolute inset-x-3 bottom-3 z-5 mx-auto flex max-w-3xl flex-col gap-2">
        {fullscreen ? choices : null}
        {activeFrame ? (
          <div className="rounded-lg border border-border bg-background px-2.5 py-2">
            {replaced ? (
              <p className="pb-1 text-xs text-muted-foreground" role="status">
                {RADAR_SOURCE_PURPOSES[wanted].label} ({RADAR_SOURCE_NAMES[wanted]}) teď neodpovídá, zobrazeno je {RADAR_SOURCE_PURPOSES[source].label} ({RADAR_SOURCE_NAMES[source]}).
              </p>
            ) : null}
            {nearFlash ? (
              <p className="flex items-center gap-1.5 pb-1 text-sm">
                <IconBoltFilled aria-hidden="true" className="size-4 shrink-0" />
                Blesk {distanceWords(nearFlash.km)}, kolem {formatTime(new Date(nearFlash.startMs), timeZone)} (družice)
              </p>
            ) : null}
            {statuses[index] === 'failed' || statuses[index] === 'incomplete' ? (
              // The time alone above a map without rain would read as "no rain".
              <p className="pb-1 text-sm" role="status">
                {statuses[index] === 'failed'
                  ? 'Snímek se nepodařilo načíst, srážky na mapě chybí.'
                  : 'Snímek se nepodařilo načíst celý, část srážek na mapě chybí.'}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              {frames.length > 1 && (
                <Button
                  size="icon"
                  type="button"
                  variant="ghost"
                  className="shrink-0"
                  aria-label={playing ? 'Zastavit animaci' : 'Přehrát animaci'}
                  onClick={() => {
                    setTouched(true);
                    setPlaying(!playing);
                  }}
                >
                  {playing ? <IconPlayerPauseFilled aria-hidden="true" /> : <IconPlayerPlayFilled aria-hidden="true" />}
                </Button>
              )}
              {frames.length > 1 ? (
                <div className="relative order-last min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-0 [&_[data-slot=slider-control]]:min-w-0 [&_[data-slot=slider-control]]:py-3">
                  {hasForecast && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-2 z-0 w-px bg-foreground/50"
                      style={{ left: `${(observationIndex / (frames.length - 1)) * 100}%` }}
                    />
                  )}
                  <Slider
                    aria-label="Čas radaru"
                    getAriaValueText={(_, value) => {
                      const frame = frames[value];
                      return frame ? `${formatTime(new Date(frame.timeMs), timeZone)}, ${statusLabel(frame, statuses[value], clock)}` : '';
                    }}
                    min={0}
                    max={frames.length - 1}
                    step={1}
                    value={[index]}
                    onValueChange={(values) => {
                      const next = Array.isArray(values) ? values[0] : values;
                      if (Number.isFinite(next)) showFrame(Math.round(next));
                    }}
                  />
                </div>
              ) : null}
              <button
                type="button"
                className="min-h-10 w-28 shrink-0 rounded-md text-right sm:text-center outline-none hover:bg-foreground/7 active:bg-foreground/14 focus-visible:ring-2 focus-visible:ring-ring"
                title={activeFrame.extrapolated ? 'Odhad posunu srážek podle větru ve výšce' : 'Zpátky na poslední měření'}
                onClick={() => showFrame(observationIndex)}
              >
                <span className="block text-sm font-semibold tabular-nums leading-tight">{formatTime(new Date(activeFrame.timeMs), timeZone)}</span>
                <span className={cn('block text-xs leading-tight', isForecast(activeFrame) ? 'text-primary' : 'text-muted-foreground')}>
                  {statusLabel(activeFrame, statuses[index], clock)}
                </span>
                <span className="sr-only">, zpátky na poslední měření</span>
              </button>
            </div>
          </div>

        ) : (
          // Without this an empty map reads as "no rain anywhere".
          <p className="rounded-lg border border-border bg-background px-3 py-2 text-sm" role="status">
            {failed ? 'Snímky radaru se nepodařilo načíst. Mapa teď srážky neukazuje.' : 'Načítání snímků radaru…'}
          </p>
        )}
        {fullscreen ? (
          <RadarLegend source={source} snow={progress.snow} className="*:bg-background *:px-1.5">
            {hasLightningPicture ? (
              <LightningLegend
                lightning={lightning}
                isMissing={isMissing}
                isOn={lightningOn}
                wasAsked={lightningAsked}
                onToggle={toggleLightning}
                timeMs={activeFrame && !isForecast(activeFrame) ? activeFrame.timeMs : 0}
                timeZone={timeZone}
              />
            ) : null}
          </RadarLegend>
        ) : null}
        {(lightning && (lightning.pictures.length || lightningAsked)) || (fullscreen && cloudsOn) ? (
          <LightningCredit newestMs={lightning?.newestMs ?? now} />
        ) : null}
      </div>
    </div>
  );

  if (fullscreen) return map;

  return (
    <div className="flex flex-col gap-2">
      <div className="relative aspect-square overflow-hidden rounded-lg sm:aspect-[4/3] [&_.leaflet-container]:!absolute [&_.leaflet-container]:!inset-0 [&_.leaflet-container]:!h-full [&_.leaflet-container]:!min-h-0 [&_.leaflet-container]:!w-full [&_.leaflet-container]:!rounded-md">
        {map}
      </div>
      <RadarLegend source={source} snow={progress.snow} />
    </div>
  );
}
