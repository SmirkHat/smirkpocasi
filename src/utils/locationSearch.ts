import { formatPlaceName } from './formatters'

type PlaceLike = {
  name: string
  lat?: number
  lon?: number
  label?: string | null
  subtitle?: string | null
  fullName?: string | null
}

/** Lowercase and drop Czech/Latin diacritics so "susice" matches "Sušice" and "gdansk" matches "Gdańsk". */
export function normalizeSearch(value: string | null | undefined) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('cs-CZ')
}

function cleanLabel(label: string | null | undefined) {
  const text = String(label ?? '').trim()
  if (!text || normalizeSearch(text) === 'obec') return ''
  return text
}

/** Extract regional context stored after the place name in `fullName`, e.g. "Plzeňský kraj, Česko". */
function regionFromFullName(name: string, fullName: string | null | undefined) {
  const full = String(fullName ?? '').trim()
  if (!full) return ''
  const parts = full.split(',').map((part) => part.trim()).filter(Boolean)
  if (parts.length <= 1) return ''
  const normName = normalizeSearch(name)
  const normShort = normalizeSearch(formatPlaceName(name))
  return parts
    .filter((part, index) => {
      if (index === 0) {
        const normPart = normalizeSearch(part)
        return normPart !== normName && normPart !== normShort
      }
      return true
    })
    .join(', ')
}

/** Human-readable secondary line for a remote search result, omitting bare "obec". */
export function placeSubtitle(place: { label?: string | null; subtitle?: string | null }) {
  const label = cleanLabel(place.label)
  const subtitle = String(place.subtitle ?? '').trim()
  return [label, subtitle].filter(Boolean).join(' · ')
}

/** Subtitle stored when saving a picked place so favorites show a region instead of "obec". */
export function savedPlaceLabel(place: { label?: string | null; subtitle?: string | null }) {
  const subtitle = String(place.subtitle ?? '').trim()
  if (subtitle) return subtitle
  return cleanLabel(place.label) || undefined
}

function formatShortCoords(lat: number, lon: number) {
  const fmt = (value: number) => value.toFixed(2).replace('.', ',').replace('-', '−')
  return `${fmt(lat)}°, ${fmt(lon)}°`
}

/** Clean secondary line for a saved favorite; coordinates appear only when two favorites share the same name. */
export function favoriteSubtitle(favorite: PlaceLike, allFavorites: PlaceLike[]) {
  const displayName = formatPlaceName(favorite.name) || favorite.name
  const normDisplay = normalizeSearch(displayName)

  const label = cleanLabel(favorite.label)
  if (label && normalizeSearch(label) !== normDisplay && normalizeSearch(label) !== normalizeSearch(favorite.name)) {
    return label
  }

  const region = regionFromFullName(favorite.name, favorite.fullName)
  if (region) return region

  const hasDuplicate = allFavorites.some(
    (other) => other !== favorite && normalizeSearch(formatPlaceName(other.name) || other.name) === normDisplay,
  )
  if (hasDuplicate && Number.isFinite(favorite.lat) && Number.isFinite(favorite.lon)) {
    return formatShortCoords(Number(favorite.lat), Number(favorite.lon))
  }

  return ''
}

/** Keep exact matches first, even when a longer namesake was saved more recently. */
export function filterSavedPlaces<T extends PlaceLike>(favorites: T[], query: string): T[] {
  const normQuery = normalizeSearch(query)
  if (!normQuery) return favorites

  const words = normQuery.split(/[\s,]+/).filter(Boolean)
  const scored: Array<{ item: T; rank: number; index: number }> = []
  favorites.forEach((item, index) => {
    const shortNorm = normalizeSearch(formatPlaceName(item.name) || item.name)
    const nameNorm = normalizeSearch(item.name)
    const contextNorm = normalizeSearch([cleanLabel(item.label), item.fullName].filter(Boolean).join(' '))

    if (shortNorm === normQuery || nameNorm === normQuery) {
      scored.push({ item, rank: 0, index })
    } else if (shortNorm.startsWith(normQuery) || nameNorm.startsWith(normQuery)) {
      scored.push({ item, rank: 1, index })
    } else if (shortNorm.includes(normQuery) || nameNorm.includes(normQuery)) {
      scored.push({ item, rank: 2, index })
    } else if (words.length && words.every((word) => nameNorm.includes(word) || contextNorm.includes(word))) {
      scored.push({ item, rank: 3, index })
    }
  })

  return scored
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ item }) => item)
}

function approxDistanceKm(a: PlaceLike, b: PlaceLike) {
  if (!Number.isFinite(a.lat) || !Number.isFinite(a.lon) || !Number.isFinite(b.lat) || !Number.isFinite(b.lon)) {
    return Infinity
  }
  const kmPerDegree = 111.2
  const northKm = (Number(a.lat) - Number(b.lat)) * kmPerDegree
  const eastKm = (Number(a.lon) - Number(b.lon)) * kmPerDegree * Math.cos((Number(a.lat) * Math.PI) / 180)
  return Math.hypot(northKm, eastKm)
}

/** Drop remote suggestions that already appear right above in the saved matches. */
export function dedupeRemotePlaces<T extends PlaceLike>(remote: T[], savedMatches: PlaceLike[]): T[] {
  if (!savedMatches.length) return remote
  return remote.filter((candidate) => {
    const candName = normalizeSearch(formatPlaceName(candidate.name) || candidate.name)
    return !savedMatches.some((saved) => {
      const savedName = normalizeSearch(formatPlaceName(saved.name) || saved.name)
      return candName === savedName && approxDistanceKm(candidate, saved) < 5
    })
  })
}

/** Locate a diacritic-insensitive substring inside `text`, returning original UTF-16 `[start, end]`. */
export function findMatchRange(text: string, query: string): [number, number] | null {
  const normQuery = normalizeSearch(query)
  if (!normQuery || !text) return null

  let normalized = ''
  const starts: number[] = []
  const ends: number[] = []

  for (let i = 0; i < text.length; ) {
    const codePoint = text.codePointAt(i)!
    const step = codePoint > 0xffff ? 2 : 1
    const ch = text.slice(i, i + step)
    const stripped = ch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/gu, '')
      .toLocaleLowerCase('cs-CZ')

    for (let j = 0; j < stripped.length; j += 1) {
      normalized += stripped[j]
      starts.push(i)
      ends.push(i + step)
    }
    i += step
  }

  const index = normalized.indexOf(normQuery)
  if (index === -1) return null
  return [starts[index], ends[index + normQuery.length - 1]]
}
