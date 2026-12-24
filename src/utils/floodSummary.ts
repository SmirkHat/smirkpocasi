import { formatHydroName } from './formatters'

type Station = {
  name?: string
  height?: number | null
  /** 0 is below the first level. null, or 0 without any limit to compare with, means nobody knows. */
  floodLevel?: number | null
  spa1?: number | null
  /** How far up to the first level, in percent. */
  spaPct?: number | null
  dry?: number | null
}

const MAX_NAMED = 3
const CLOSE_TO_FIRST_LEVEL_PCT = 80
/** The official names of the three flood levels. */
const LEVEL_NAMES = { 1: 'bdělost', 2: 'pohotovost', 3: 'ohrožení' }

export function hasKnownFloodLevel(station: Station) {
  if (station.floodLevel == null) return false
  return station.floodLevel > 0 || station.spa1 != null || station.spaPct != null
}

/** What the height means, in words: 57 cm is low in one river and a flood in another. */
export function floodStateText(station: Station) {
  if (!hasKnownFloodLevel(station)) return 'stupeň neznámý'
  const level = Number(station.floodLevel)
  if (level > 0) return `${level}. stupeň, ${LEVEL_NAMES[level]}`
  if (station.dry != null && station.height != null && station.height <= station.dry) return 'nízký stav'
  if ((station.spaPct ?? 0) >= CLOSE_TO_FIRST_LEVEL_PCT) return 'blízko 1. stupně'
  return 'normální stav'
}

/** One sentence that answers "are the rivers dangerous" for the nearest stations. */
export function floodSummary(stations: Station[]): string | null {
  const flooded = stations.filter((station) => Number(station.floodLevel) > 0)
  if (flooded.length) {
    const named = [...flooded]
      .sort((a, b) => Number(b.floodLevel) - Number(a.floodLevel))
      .slice(0, MAX_NAMED)
      .map((station) => `${formatHydroName(station.name)} (${station.floodLevel}. stupeň)`)
    const rest = flooded.length - named.length
    return `Povodňový stupeň platí na: ${named.join(', ')}${rest > 0 ? ` a dalších: ${rest}` : ''}.`
  }

  const known = stations.filter(hasKnownFloodLevel).length
  if (!known) return null
  return `Žádná z nejbližších stanic teď nehlásí povodňový stupeň (hodnocené stanice: ${known}).`
}
