/**
 * Meteocentrum.cz forecast, unofficially.
 *
 * The site has no public JSON API of its own — the developer API in its footer is the paid Meteosource service. What a
 * browser gets is what this handler reads:
 *
 *   /json-hledat/{query}?type=Forecast   the place search, the only JSON answer of its own
 *   /meteogram/{slug}                    the whole forecast as the JSON its chart is drawn from
 *   /predpoved-pocasi/{slug}             the rendered page: the minute nowcast, the day texts, warnings, neighbours
 *   /aktualni-pocasi/{slug}              their reading for the place
 *
 * Query: ?place=<slug> | ?q=<name> | ?lat=&lon=, and &parts=meteogram,forecast,observation (meteogram alone by default).
 * docs/meteocentrum-api.md describes every endpoint and the shapes. Keep the rate low: each part is a page of 150 kB
 * rendered for the request.
 */
import {
  meteocentrumUrls,
  nearestPlace,
  parseForecastPage,
  parseMeteogramPage,
  parseObservationPage,
  searchPlaces,
  type MeteocentrumPlace,
} from '../src/api/meteocentrum'

const USER_AGENT = 'SmirkPocasi/2.0 (https://smirkhat.org; weather app)'
const PAGE_TIMEOUT_MS = 8000
const LOOKUP_TIMEOUT_MS = 2000
/** The site renders a page on every request, so a place is asked for once in five minutes at most. */
const CACHE_TTL_MS = 5 * 60 * 1000
/** Place lookup adds a reverse geocode and a search request (~1–2 s); coordinates rarely change slugs. */
const PLACE_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const CACHE_MAX_ENTRIES = 300

const PHOTON_REVERSE_URL = 'https://photon.komoot.io/reverse'
const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse'
const PARTS = ['meteogram', 'forecast', 'observation'] as const

const cache = new Map<string, { at: number; data: Record<string, unknown> }>()
const placeCache = new Map<string, { at: number; place: MeteocentrumPlace }>()

function readCache(key: string) {
  const entry = cache.get(key)
  if (!entry) return null
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    cache.delete(key)
    return null
  }
  return entry.data
}

function writeCache(key: string, data: Record<string, unknown>) {
  if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value as string)
  cache.set(key, { at: Date.now(), data })
}

function readPlaceCache(key: string): MeteocentrumPlace | null {
  const entry = placeCache.get(key)
  if (!entry) return null
  if (Date.now() - entry.at > PLACE_CACHE_TTL_MS) {
    placeCache.delete(key)
    return null
  }
  return entry.place
}

function writePlaceCache(key: string, place: MeteocentrumPlace) {
  if (placeCache.size >= CACHE_MAX_ENTRIES) placeCache.delete(placeCache.keys().next().value as string)
  placeCache.set(key, { at: Date.now(), place })
}

function parseCoordinate(value: unknown): number | null {
  if (typeof value === 'string' && !value.trim()) return null
  if (value === null || value === undefined) return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function searchTermFromSlug(slug: string): string {
  return slug.replace(/-\d+$/, '').replace(/-/g, ' ')
}

async function fetchText(url: string) {
  const response = await fetch(url, {
    headers: { Accept: 'text/html', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
  })
  if (!response.ok) {
    const error: any = new Error(`meteocentrum.cz ${response.status}`)
    error.status = response.status
    throw error
  }
  return response.text()
}

/** The place name of coordinates, from the two geocoders the app already names places with. */
async function reverseName(lat: number, lon: number): Promise<{ name: string | null; area: string | null }> {
  const photon = new URLSearchParams({ lat: String(lat), lon: String(lon), limit: '1' })
  try {
    const response = await fetch(`${PHOTON_REVERSE_URL}?${photon}`, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    })
    const properties = (await response.json())?.features?.[0]?.properties || {}
    const name = properties.city || properties.town || properties.village || properties.district || null
    if (name) return { name, area: properties.county || properties.state || null }
  } catch {
    // The next geocoder gets its turn.
  }

  const nominatim = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
    format: 'jsonv2',
    zoom: '12',
    'accept-language': 'cs',
  })
  try {
    const response = await fetch(`${NOMINATIM_REVERSE_URL}?${nominatim}`, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    })
    const address = (await response.json())?.address || {}
    const name = address.city || address.town || address.village || address.municipality || address.county || null
    return { name, area: address.county || address.state || null }
  } catch {
    return { name: null, area: null }
  }
}

async function search(query: string): Promise<MeteocentrumPlace[]> {
  return searchPlaces(JSON.parse(await fetchText(meteocentrumUrls.search(query))))
}

/**
 * A slug works as it is; a name is searched; coordinates are named first. A name the site does not know is tried again
 * as its district, because small villages sit inside the forecast of the town next to them.
 */
async function resolvePlace(
  query: Record<string, string>,
): Promise<{ place: MeteocentrumPlace | null; status?: number; error?: string }> {
  const slug = String(query.place || '').trim().toLowerCase()
  if (slug) {
    if (!/^[a-z0-9-]+$/.test(slug)) return { place: null, status: 400, error: 'Neplatný tvar místa.' }
    const cacheKey = `slug:${slug}`
    const cached = readPlaceCache(cacheKey)
    if (cached) return { place: cached }
    // A slug may carry an OSM id — `smichov-3065743` — that the search does not know.
    const places = await search(searchTermFromSlug(slug)).catch(() => [])
    const match = places.find((place) => place.slug === slug)
    if (match) {
      writePlaceCache(cacheKey, match)
      return { place: match }
    }
    // A slug the search does not return is still worth asking the page for: some of them have no search entry.
    return {
      place: {
        name: slug,
        slug,
        placeId: null,
        lat: null,
        lon: null,
        region: null,
        district: null,
        country: null,
        countryCode: null,
        timezone: null,
        elevation: null,
        population: null,
        kind: null,
        url: meteocentrumUrls.forecast(slug),
      },
    }
  }

  const lat = parseCoordinate(query.lat)
  const lon = parseCoordinate(query.lon)
  const point = lat !== null && lon !== null ? { lat, lon } : null
  const typed = String(query.q || '').trim()

  if (!typed && !point) return { place: null, status: 400, error: 'Chybí místo, název nebo souřadnice.' }

  const coordCacheKey = point && !typed ? `coord:${point.lat.toFixed(2)},${point.lon.toFixed(2)}` : null
  if (coordCacheKey) {
    const cached = readPlaceCache(coordCacheKey)
    if (cached) return { place: cached }
  }

  const candidates: string[] = []
  let fallbackArea: string | null = null
  if (typed) candidates.push(typed)
  if (point && !typed) {
    const named = await reverseName(point.lat, point.lon)
    if (named.name) candidates.push(named.name)
    fallbackArea = named.area
  }

  for (const candidate of candidates) {
    const places = await search(candidate).catch(() => [])
    if (!places.length) continue
    const place = point ? nearestPlace(places, point) ?? places[0] : places[0]
    if (coordCacheKey) writePlaceCache(coordCacheKey, place)
    return { place }
  }

  if (fallbackArea) {
    const places = await search(fallbackArea).catch(() => [])
    if (places.length) {
      const place = point ? nearestPlace(places, point) ?? places[0] : places[0]
      if (coordCacheKey) writePlaceCache(coordCacheKey, place)
      return { place }
    }
  }

  return { place: null, status: 404, error: 'Meteocentrum toto místo nezná.' }
}

function askedParts(query: Record<string, string>): string[] {
  const raw = String(query.parts || 'meteogram')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const known = raw.filter((part) => (PARTS as readonly string[]).includes(part))
  return known.length ? [...new Set(known)] : ['meteogram']
}

export default async function handler(req, res) {
  const query = req.query || {}

  let found: { place: MeteocentrumPlace | null; status?: number; error?: string }
  try {
    found = await resolvePlace(query)
  } catch (error) {
    res.status(502).json({ error: 'Meteocentrum.cz is unavailable.', detail: error.message })
    return
  }

  if (!found.place) {
    res.status(found.status ?? 404).json({ error: found.error })
    return
  }

  const place = found.place
  const parts = askedParts(query)
  const key = `${place.slug}|${parts.join(',')}`

  const cached = readCache(key)
  if (cached) {
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=900')
    res.setHeader('X-Cache', 'HIT')
    res.status(200).json(cached)
    return
  }

  try {
    const answers = await Promise.all(
      parts.map(async (part) => {
        if (part === 'meteogram') {
          return ['meteogram', parseMeteogramPage(await fetchText(meteocentrumUrls.meteogram(place.slug)))]
        }
        if (part === 'observation') {
          return ['observation', parseObservationPage(await fetchText(meteocentrumUrls.observation(place.slug)))]
        }
        return ['forecast', parseForecastPage(await fetchText(meteocentrumUrls.forecast(place.slug)), { slug: place.slug })]
      }),
    )

    const parsed = Object.fromEntries(answers) as Record<string, any>
    if (parsed.meteogram === null) throw new Error('Meteogram page carried no data.')

    const forecast = parsed.forecast ?? null
    const payload = {
      source: 'meteocentrum',
      unofficial: true,
      fetchedAt: new Date().toISOString(),
      place: {
        ...place,
        name: forecast?.place?.name ?? place.name,
        region: forecast?.place?.region ?? place.region,
        country: forecast?.place?.country ?? place.country,
        timezone: forecast?.place?.timezone ?? place.timezone,
      },
      ...(forecast ? { forecast } : {}),
      ...(parsed.meteogram ? { meteogram: parsed.meteogram } : {}),
      ...(parsed.observation ? { observation: parsed.observation } : {}),
      links: {
        forecast: meteocentrumUrls.forecast(place.slug),
        meteogram: meteocentrumUrls.meteogram(place.slug),
        observation: meteocentrumUrls.observation(place.slug),
        search: meteocentrumUrls.search(searchTermFromSlug(place.slug)),
        radar: `https://www.meteocentrum.cz/radar?source-placeid=${place.slug}`,
      },
    }

    writeCache(key, payload)

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=900')
    res.setHeader('X-Cache', 'MISS')
    res.status(200).json(payload)
  } catch (error) {
    const status = error.status === 404 ? 404 : 502
    res.status(status).json({ error: 'Meteocentrum.cz forecast is unavailable.', detail: error.message })
  }
}
