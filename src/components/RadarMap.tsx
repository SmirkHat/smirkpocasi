import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { inOperaGrid } from '../utils/operaRadar'
import { MapContainer, Pane, TileLayer, WMSTileLayer, ZoomControl } from 'react-leaflet'
import { IconBoltFilled } from '@/components/ui/icons'
import { cn } from '@/lib/utils'
import { BASEMAP } from '../config/basemap'
import { LIGHTNING_KEY } from '../config/lightning'
import { RADAR_PAGE_ZOOM, RADAR_SOURCES, RADAR_SOURCE_KEY, RADAR_SOURCE_NAMES, RADAR_SOURCE_PURPOSES, type RadarSource } from '../config/radar'
import { knownTimeZone } from '../hooks/useHomeBundle'
import { useLightning } from '../hooks/useLightning'
import { useNow } from '../hooks/useNow'
import { useRadarEstimate, useRadarFrames, useRadarPlayback } from '../hooks/useRadar'
import { useUiStore } from '../store/uiStore'
import { formatPlaceName, formatTime } from '../utils/formatters'
import { locationInChmiRadarCoverage } from '../utils/geo'
import { distanceWords, flashesAt, isInLightningArea, latestFlashNear } from '../utils/lightning'
import { isForecast } from '../utils/radarFrames'
import { LightningLegend } from './LightningLegend'
import { RadarChoices } from './RadarChoices'
import { LightningPicture, LocationMarker, RadarPicture, Recenter, type RadarProgress } from './RadarLayers'
import { RadarCredits, RadarLegend, RangeLegend, SatelliteCredit } from './RadarLegend'
import { RadarPlayer } from './RadarPlayer'
import 'leaflet/dist/leaflet.css'

/** One radar pixel is about a kilometre wide; closer in, a single one would fill the screen and suggest precision. */
const MAP_MAX_ZOOM = 14
/** Further out the world is smaller than the screen. */
const MAP_MIN_ZOOM = 4

const saveData = () => Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData)
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function rememberSource(source: RadarSource) {
  try {
    localStorage.setItem(RADAR_SOURCE_KEY, source)
  } catch {
    // The choice then lasts only for this visit.
  }
}

function rememberedSource(): RadarSource {
  try {
    const stored = localStorage.getItem(RADAR_SOURCE_KEY)
    return RADAR_SOURCES.find((source) => source === stored) ?? 'librewxr'
  } catch {
    return 'librewxr'
  }
}

function rememberedLightning() {
  try {
    return localStorage.getItem(LIGHTNING_KEY) !== 'off'
  } catch {
    return true
  }
}

const sourceWords = (source: RadarSource) => `${RADAR_SOURCE_PURPOSES[source].label} (${RADAR_SOURCE_NAMES[source]})`

const EVERYTHING_LOADING: RadarProgress = { statuses: {}, snow: false, visible: null }

/** Without `fullscreen` it is a preview: a smaller map with only the player under it. */
export default function RadarMap({ location, fullscreen = false }: {
  location?: { lat?: number; lon?: number; name?: string }
  fullscreen?: boolean
}) {
  const openLocationPicker = useUiStore((state) => state.openLocationPicker)
  const placeName = formatPlaceName(location?.name) || location?.name
  const lat = location?.lat ?? 50.0755
  const lon = location?.lon ?? 14.4378
  const center = useMemo((): [number, number] => [lat, lon], [lat, lon])
  const initialZoom = fullscreen ? RADAR_PAGE_ZOOM : RADAR_PAGE_ZOOM - 1
  const available = { librewxr: true, chmi: locationInChmiRadarCoverage(location), opera: inOperaGrid(lat, lon), rainviewer: true }
  const panel = useRef<HTMLDivElement>(null)

  const now = useNow()
  const [wanted, setWanted] = useState(rememberedSource)
  const [progress, setProgress] = useState(EVERYTHING_LOADING)
  const [touched, setTouched] = useState(false)
  const timeZone = useMemo(() => knownTimeZone({ lat, lon }), [lat, lon])
  const [mapMotion] = useState(() => !prefersReducedMotion())
  const { radar, setRadar, failed, giveUpOn, retry, choosing } = useRadarFrames(wanted, available, now)

  const frames = useMemo(() => radar?.frames ?? [], [radar])
  const statuses = useMemo(() => frames.map((frame) => progress.statuses[frame.id] ?? 'loading'), [frames, progress])
  const { index, observationIndex, playing, setPlaying, select } = useRadarPlayback(frames, statuses)
  const activeFrame = progress.visible ?? frames[index]
  const source = activeFrame?.source ?? radar?.source ?? wanted
  const replaced = !choosing && radar && source === radar.source && source !== wanted && available[wanted]
  // A device clock that runs behind would put the newest measurement into the future and call them all current.
  const clock = Math.max(now, frames[observationIndex]?.timeMs ?? 0)

  useRadarEstimate(radar, setRadar, statuses[index] === 'ready', { lat, lon })

  const [lightningOn, setLightningOn] = useState(rememberedLightning)
  const [lightningAsked, setLightningAsked] = useState(false)
  const [cloudsOn, setCloudsOn] = useState(false)
  const hasLightningPicture = isInLightningArea({ lat, lon })
  // After the radar itself: the flashes explain its picture and must not delay it.
  const { lightning, isMissing } = useLightning(
    fullscreen && lightningOn && hasLightningPicture && statuses.includes('ready'),
    now,
  )
  const flashes = useMemo(
    () => (lightning && activeFrame && !isForecast(activeFrame) ? flashesAt(lightning, activeFrame.timeMs) : []),
    [activeFrame, lightning],
  )
  const nearFlash = lightning && latestFlashNear(lightning, { lat, lon }, clock)
  const showsSatellite = cloudsOn || Boolean(lightning && (lightning.pictures.length || lightningAsked))

  const latestFailed = ['failed', 'incomplete'].includes(statuses[observationIndex])
  useEffect(() => {
    if (radar && latestFailed && navigator.onLine) giveUpOn(radar.source)
  }, [giveUpOn, latestFailed, radar])

  const onProgress = useCallback((next: RadarProgress) => {
    setProgress((current) => {
      const ids = Object.keys(next.statuses)
      const unchanged =
        current.visible?.id === next.visible?.id &&
        current.snow === next.snow &&
        ids.length === Object.keys(current.statuses).length &&
        ids.every((id) => current.statuses[id] === next.statuses[id])
      return unchanged ? current : next
    })
  }, [])

  const toggleLightning = () => {
    setLightningOn(!lightningOn)
    setLightningAsked(true)
    try {
      localStorage.setItem(LIGHTNING_KEY, lightningOn ? 'off' : 'on')
    } catch {
      // The choice then lasts only for this visit.
    }
  }

  const changeSource = (next: RadarSource) => {
    setPlaying(false)
    setWanted(next)
    rememberSource(next)
    retry()
  }

  const map = (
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
      zoomControl={false}
      attributionControl={false}
      className="motion-fade h-full!"
    >
      <Recenter center={center} zoom={initialZoom} panel={panel} />
      <ZoomControl position="topright" zoomInTitle="Přiblížit" zoomOutTitle="Oddálit" />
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
        preload={radar?.source === 'opera' ? playing : touched || (fullscreen && !saveData())}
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
        <LocationMarker label={placeName} position={center} interactive={fullscreen} />
      </Pane>
    </MapContainer>
  )

  const notices = (
    <>
      {replaced ? (
        <p className="motion-fade text-sm" role="status">
          {sourceWords(wanted)} teď neodpovídá, zobrazeno je {sourceWords(source)}.
        </p>
      ) : null}
      {nearFlash ? (
        <p className="motion-fade flex items-center gap-1.5 text-sm">
          <IconBoltFilled aria-hidden="true" className="size-4 shrink-0" />
          Blesk {distanceWords(nearFlash.km)}, kolem {formatTime(new Date(nearFlash.startMs), timeZone)} (družice)
        </p>
      ) : null}
      {statuses[index] === 'failed' || statuses[index] === 'incomplete' ? (
        // The time alone above a map without rain would read as "no rain".
        <p className="motion-fade text-sm" role="status">
          {progress.visible && source !== radar?.source
            ? `Snímek chybí, dál se zobrazuje ${sourceWords(source)}.`
            : statuses[index] === 'failed'
              ? 'Snímek se nepodařilo načíst, srážky na mapě chybí.'
              : 'Snímek se nepodařilo načíst celý, část srážek na mapě chybí.'}
        </p>
      ) : null}
    </>
  )

  const player = (
    <RadarPlayer
      frames={frames}
      index={index}
      observationIndex={observationIndex}
      statuses={statuses}
      playing={playing}
      onPlayingChange={(next) => {
        setTouched(true)
        setPlaying(next)
      }}
      onSelect={(next) => {
        setTouched(true)
        setPlaying(false)
        select(next)
      }}
      clock={clock}
      timeZone={timeZone}
      failed={failed}
      choosing={choosing}
      visible={activeFrame}
      oneLine={fullscreen}
    />
  )

  if (!fullscreen) {
    return (
      <>
        <div className="overflow-hidden rounded-lg bg-foreground/5">
          <div className="aspect-[6/5] bg-map sm:aspect-[3/2] lg:aspect-square">{map}</div>
          <div className="p-2">
            <div className="px-1 pb-1.5 empty:hidden">{notices}</div>
            {player}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
          <RadarCredits source={source} className="contents" />
          <RangeLegend source={source} />
          <RadarLegend source={source} snow={progress.snow} className="contents" />
        </div>
      </>
    )
  }

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-map max-sm:[&_.leaflet-control-zoom]:hidden">
      {map}
      {/* One panel: on a phone it grows out of the bar under it, on a wider screen it floats. It stands on its lower edge,
          so whatever comes and goes has its place above the player, and the slider stays under the thumb. */}
      <div
        ref={panel}
        className={cn(
          'absolute inset-x-0 bottom-0 z-5 flex flex-col gap-1 rounded-t-2xl border-t border-border bg-background px-3 pt-2.5',
          'sm:inset-x-3 sm:bottom-3 sm:mx-auto sm:max-w-4xl sm:rounded-2xl sm:border sm:px-2.5 sm:pb-1',
        )}
      >
        <div className="flex flex-col gap-x-4 pb-1.5 empty:hidden sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          {notices}
          {showsSatellite ? <SatelliteCredit timeMs={lightning?.newestMs ?? now} className="motion-fade text-xs text-muted-foreground" /> : null}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-2 md:gap-4">
          <div className="min-w-0 flex-1">{player}</div>
          <RadarChoices
            source={choosing && available[wanted] ? wanted : radar?.source ?? wanted}
            available={available}
            onSourceChange={changeSource}
            cloudsOn={cloudsOn}
            onCloudsChange={setCloudsOn}
            placeName={placeName || 'Vybrané místo'}
            onPlaceClick={openLocationPicker}
          />
        </div>
        <div className="text-xs text-muted-foreground sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-4">
          <div className="flex min-h-8 items-center gap-2">
            <RadarLegend source={source} snow={progress.snow} className="flex min-w-0 flex-1 flex-wrap gap-x-3" />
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
          </div>
          <div className="flex flex-wrap items-center gap-x-2">
            <RangeLegend source={source} />
            <RadarCredits source={source} className="contents" />
          </div>
        </div>
      </div>
    </div>
  )
}
