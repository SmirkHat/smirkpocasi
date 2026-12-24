import { formatHydroName } from './formatters'

type Station = { name?: string; floodLevel?: number | null; spa1?: number | null }

const MAX_NAMED = 3

/**
 * One sentence that answers "are the rivers dangerous" for the nearest stations.
 * Stations without flood thresholds report level 0 as well, so they must not count as safe.
 */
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

  const known = stations.filter((station) => station.spa1 != null).length
  if (!known) return null
  return `Žádná z nejbližších stanic teď nehlásí povodňový stupeň (hodnocené stanice: ${known}).`
}
