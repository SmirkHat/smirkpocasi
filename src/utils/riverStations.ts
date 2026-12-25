import { formatClock, formatHydroName } from './formatters'
import { distanceMeters } from './locationPolicy'
import { expectedFloodLevel, type RiverForecast } from './riverForecast'

/** A gauge as /api/hydro sends it. Stations known only from the map have no limits, trend or history. */
export type RiverStation = {
  id: string | number
  name?: string
  river?: string
  lat?: number
  lon?: number
  height?: number | null
  flow?: number | null
  waterTemperature?: number | null
  /** 0 is below the first level, null means that nobody knows. */
  floodLevel?: number | null
  /** Percent of the way to the first level, or to `fillReference` where no levels exist. */
  spaPct?: number | null
  fillReference?: string | null
  spa1?: number | null
  spa2?: number | null
  spa3?: number | null
  dry?: number | null
  trend?: number | null
  history?: Array<{ t: string; v: number }>
  forecast?: RiverForecast | null
  time?: string | null
  country?: string
  distance?: number
  /** Time of the reading, set only when the data is old: words that calm must not go without it. */
  oldSince?: string
}

/** On a calm day 4 of 181 gauges stand above 80 % of the first level, mostly over weirs, and none above 90 %. */
const CLOSE_TO_FIRST_LEVEL_PCT = 90

/** The official names of the three flood levels. */
const LEVEL_NAMES = { 1: 'bdělost', 2: 'pohotovost', 3: 'ohrožení' }
const MAX_NAMED = 3
const HOUR_MS = 60 * 60 * 1000
/** A flood can come within an hour, so nothing older than that may say that there is none. */
const OLD_AFTER_MS = HOUR_MS

/** An older API sends 0 instead of null for gauges without any limit to compare with. */
export function hasKnownFloodLevel(station: RiverStation) {
  if (station.floodLevel == null) return false
  return station.floodLevel > 0 || station.spa1 != null || station.spaPct != null
}

export function isFlooded(station: RiverStation) {
  return Number(station.floodLevel) > 0
}

/** The percentage counts only where the level is known: elsewhere it is measured against something else. */
export function isCloseToFlood(station: RiverStation) {
  return station.floodLevel === 0 && Number(station.spaPct) >= CLOSE_TO_FIRST_LEVEL_PCT
}

/** What the height means, in words: 57 cm is low in one river and a flood in another. */
export function floodStateText(station: RiverStation) {
  if (!hasKnownFloodLevel(station)) return 'stupeň neznámý'
  if (isFlooded(station)) return `${station.floodLevel}. stupeň, ${LEVEL_NAMES[Number(station.floodLevel)]}`
  if (isCloseToFlood(station)) return 'blízko 1. stupně'
  const then = station.oldSince ? ` v ${station.oldSince}` : ''
  if (station.dry != null && station.height != null && station.height <= station.dry) return `nízký stav${then}`
  return `normální stav${then}`
}

/** Colour of those words: the same steps as in the bar next to them. */
export function floodStateClass(station: RiverStation) {
  const level = Number(station.floodLevel)
  // The red of the bar would be too dark for small text.
  if (level >= 3) return 'font-medium text-destructive-foreground'
  if (level === 2) return 'font-medium text-level-2'
  return level === 1 || isCloseToFlood(station) ? 'font-medium text-level-1' : 'text-muted-foreground'
}

/** Time of river data that may not hold any more: the last load failed, or it was long ago. */
export function oldRiverTime(updatedAt: string | undefined, offline: boolean, now: number) {
  if (!updatedAt) return undefined
  return offline || now - Date.parse(updatedAt) > OLD_AFTER_MS ? formatClock(updatedAt) : undefined
}

export function oldRiverText(oldSince: string, offline: boolean) {
  return `Stavy řek jsou z ${oldSince}${offline ? ', nové se nepodařilo načíst' : ''}. Od té doby se mohly změnit.`
}

/** `level` is the highest one in force, and the first one when a river is close to it. */
export type WaterNotice = { state: 'calm'; text: string } | { state: 'flood' | 'close'; level: number; text: string }

function named(station: RiverStation, fact: string) {
  return `${formatHydroName(station.name)} (${[fact, station.distance == null ? null : `${station.distance}\u00a0km`].filter(Boolean).join(', ')})`
}

/** What a visitor of the water page has to know first. Takes stations in the order of `rankStations`. */
export function waterNotice(stations: RiverStation[]): WaterNotice | null {
  const flooded = stations.filter(isFlooded)
  if (flooded.length) {
    const nearest = flooded.slice(0, MAX_NAMED)
    const highest = flooded.reduce((worst, station) => (Number(station.floodLevel) > Number(worst.floodLevel) ? station : worst))
    // The nearest ones matter most, but a higher level further away must not hide behind "a dalších".
    const worse = nearest.some((station) => station.floodLevel === highest.floodLevel) ? null : highest
    const rest = flooded.length - nearest.length - (worse ? 1 : 0)
    const list = nearest.map((station) => named(station, `${station.floodLevel}.\u00a0stupeň`)).join(', ')
    return {
      state: 'flood',
      level: Math.min(3, Number(highest.floodLevel)),
      text: [
        `Povodňový stupeň: ${list}.`,
        worse ? `Nejvyšší v okolí: ${named(worse, `${worse.floodLevel}.\u00a0stupeň`)}.` : null,
        rest > 0 ? `Dalších stanic: ${rest}.` : null,
      ]
        .filter(Boolean)
        .join(' '),
    }
  }

  const close = stations.filter(isCloseToFlood)
  if (close.length) {
    const list = close.slice(0, MAX_NAMED).map((station) => named(station, `${Math.round(station.spaPct!)}\u00a0%`)).join(', ')
    const rest = close.length - MAX_NAMED
    return { state: 'close', level: 1, text: `Blízko 1. povodňového stupně: ${list}.${rest > 0 ? ` Dalších stanic: ${rest}.` : ''}` }
  }

  if (stations.some((station) => station.oldSince)) return null
  const known = stations.filter(hasKnownFloodLevel).length
  return known ? { state: 'calm', text: `Povodňový stupeň teď v okolí neplatí (hodnocené stanice: ${known}).` } : null
}

function urgency(station: RiverStation) {
  if (isFlooded(station)) return 0
  if (expectedFloodLevel(station)) return 1
  return isCloseToFlood(station) ? 2 : 3
}

export function isUrgent(station: RiverStation) {
  return urgency(station) < 3
}

/**
 * Every gauge around the place once: flooded ones first, then those that ČHMÚ expects to be, then those close to the
 * first level, whatever their distance, then the rest. The nearest one leads each group.
 */
export function rankStations(
  profiles: RiverStation[],
  mapStations: RiverStation[],
  place: { lat?: number; lon?: number } | null,
  oldSince?: string,
  now = Date.now(),
) {
  const byId = new Map<string, RiverStation>()
  // Profiles carry more detail, so they replace what the map knows about the same gauge.
  for (const station of [...mapStations, ...profiles]) byId.set(String(station.id), { ...byId.get(String(station.id)), ...station })

  const distanceTo = ({ lat, lon }: RiverStation) =>
    place?.lat == null || place.lon == null || lat == null || lon == null
      ? undefined
      : Math.round(distanceMeters({ lat: place.lat, lon: place.lon }, { lat, lon }) / 1000)
  const stations = [...byId.values()].map((station) => ({
    ...station,
    oldSince,
    distance: station.distance ?? distanceTo(station),
    // A saved copy can outlive what it says about the future. The hour of grace bridges the time to the next load.
    forecast: station.forecast && Date.parse(station.forecast.peak.t) > now - HOUR_MS ? station.forecast : null,
  }))
  return stations.sort((a, b) => urgency(a) - urgency(b) || (a.distance ?? Infinity) - (b.distance ?? Infinity))
}

export function matchesQuery(station: RiverStation, query: string) {
  const wanted = normalized(query)
  return !wanted || normalized(station.name).includes(wanted) || normalized(station.river).includes(wanted)
}

function normalized(text: string | undefined) {
  return String(text ?? '').trim().toLocaleLowerCase('cs').normalize('NFD').replace(/\p{M}/gu, '')
}

/** Where the three levels sit on every gauge, so rivers of any size can be compared down the list. */
export const LEVEL_MARKS = [0.6, 0.78, 0.94]

/**
 * How far the bar reaches, 0 to 1. The space up to the first level is linear in percent; above it each level has
 * its own stretch, because the real distances between the levels differ from river to river.
 */
export function gaugeFill(station: RiverStation): number | null {
  const { height, spa1, spa2, spa3, spaPct } = station
  if (spaPct == null) return null
  if (spaPct <= 100) return Math.max(0.01, (spaPct / 100) * LEVEL_MARKS[0])

  const steps = [spa1, spa2, spa3]
  if (height == null || steps.some((step) => step == null)) return levelMiddle(Number(station.floodLevel) || 1)
  for (let index = 0; index < 2; index += 1) {
    const [from, to] = [steps[index]!, steps[index + 1]!]
    if (height < to) return LEVEL_MARKS[index] + ((height - from) / (to - from)) * (LEVEL_MARKS[index + 1] - LEVEL_MARKS[index])
  }
  return 1
}

/** Without the limits in centimetres only the level itself is certain. */
function levelMiddle(level: number) {
  return ((LEVEL_MARKS[level - 1] ?? 1) + (LEVEL_MARKS[level] ?? 1)) / 2
}
