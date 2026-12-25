/**
 * Approximate client location for "Moje poloha" when GPS is unavailable.
 * Prefer Vercel / Cloudflare edge geo headers, then public IP geolocation.
 */

import { visitorIp } from '../src/server/visitorIp'

const USER_AGENT = 'SmirkPocasi/1.0 (https://smirkhat.org; weather app)'
const IP_LOOKUP_TIMEOUT_MS = 1500
/** A first visit can ask twice, for the weather around it and for the place alone. Nothing of it is written down. */
const LOOKUP_SHARED_MS = 5 * 60 * 1000
const MAX_SHARED_LOOKUPS = 500

/** Country → approx capital coords when headers only expose a country code. */
const COUNTRY_FALLBACK = {
  CZ: { name: 'Praha', lat: 50.0755, lon: 14.4378 },
  SK: { name: 'Bratislava', lat: 48.1486, lon: 17.1077 },
  DE: { name: 'Berlín', lat: 52.52, lon: 13.405 },
  AT: { name: 'Vídeň', lat: 48.2082, lon: 16.3738 },
  PL: { name: 'Varšava', lat: 52.2297, lon: 21.0122 },
  HU: { name: 'Budapešť', lat: 47.4979, lon: 19.0402 },
  FR: { name: 'Paříž', lat: 48.8566, lon: 2.3522 },
  IT: { name: 'Řím', lat: 41.9028, lon: 12.4964 },
  ES: { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
  GB: { name: 'Londýn', lat: 51.5074, lon: -0.1278 },
  US: { name: 'Washington, D.C.', lat: 38.9072, lon: -77.0369 },
  CA: { name: 'Ottawa', lat: 45.4215, lon: -75.6972 },
  CH: { name: 'Bern', lat: 46.948, lon: 7.4474 },
  NL: { name: 'Amsterdam', lat: 52.3676, lon: 4.9041 },
  BE: { name: 'Brusel', lat: 50.8503, lon: 4.3517 },
  SE: { name: 'Stockholm', lat: 59.3293, lon: 18.0686 },
  NO: { name: 'Oslo', lat: 59.9139, lon: 10.7522 },
  DK: { name: 'Kodaň', lat: 55.6761, lon: 12.5683 },
  FI: { name: 'Helsinky', lat: 60.1699, lon: 24.9384 },
  IE: { name: 'Dublin', lat: 53.3498, lon: -6.2603 },
  PT: { name: 'Lisabon', lat: 38.7223, lon: -9.1393 },
  HR: { name: 'Záhřeb', lat: 45.815, lon: 15.9819 },
  SI: { name: 'Lublaň', lat: 46.0569, lon: 14.5058 },
  RO: { name: 'Bukurešť', lat: 44.4268, lon: 26.1025 },
  UA: { name: 'Kyjev', lat: 50.4501, lon: 30.5234 },
}

function header(req, name) {
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()]
  if (Array.isArray(raw)) return String(raw[0] || '').trim()
  return String(raw || '').trim()
}

function decodeHeaderValue(value) {
  if (!value) return ''
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}

function finiteNumber(value) {
  if (value == null || String(value).trim() === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function buildResult({ name, lat, lon, country, region, city, source, accuracy }) {
  const label = [city && city !== name ? city : null, region, country].filter(Boolean).join(' · ')
  return {
    name: name || city || 'Přibližná poloha',
    lat: Number(lat.toFixed(5)),
    lon: Number(lon.toFixed(5)),
    ...(label ? { label } : {}),
    ...(country ? { country } : {}),
    source,
    accuracy,
  }
}

/** Cloudflare sees the visitor directly. XX and T1 (Tor) say nothing about where they are. */
function cloudflareCountry(req) {
  const country = header(req, 'cf-ipcountry').toUpperCase()
  return /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : null
}

/** City-level coordinates from the edge, when the platform provides them. */
function fromEdgeCoordinates(req) {
  const vercelLat = finiteNumber(header(req, 'x-vercel-ip-latitude'))
  const vercelLon = finiteNumber(header(req, 'x-vercel-ip-longitude'))
  const vercelCity = decodeHeaderValue(header(req, 'x-vercel-ip-city'))
  const vercelCountry = header(req, 'x-vercel-ip-country').toUpperCase()
  const vercelRegion = decodeHeaderValue(header(req, 'x-vercel-ip-country-region'))

  // Behind Cloudflare, Vercel locates Cloudflare's edge instead of the visitor.
  const locatesVisitor = !cloudflareCountry(req) || cloudflareCountry(req) === vercelCountry
  if (vercelLat != null && vercelLon != null && locatesVisitor) {
    return buildResult({
      name: vercelCity || 'Přibližná poloha',
      lat: vercelLat,
      lon: vercelLon,
      country: vercelCountry || null,
      region: vercelRegion || null,
      city: vercelCity || null,
      source: 'vercel',
      accuracy: 'ip',
    })
  }

  const cfLat = finiteNumber(header(req, 'cf-iplatitude'))
  const cfLon = finiteNumber(header(req, 'cf-iplongitude'))
  const cfCity = decodeHeaderValue(header(req, 'cf-ipcity'))
  const cfCountry = header(req, 'cf-ipcountry').toUpperCase()
  const cfRegion = decodeHeaderValue(header(req, 'cf-region'))

  if (cfLat != null && cfLon != null) {
    return buildResult({
      name: cfCity || 'Přibližná poloha',
      lat: cfLat,
      lon: cfLon,
      country: cfCountry || null,
      region: cfRegion || null,
      city: cfCity || null,
      source: 'cloudflare',
      accuracy: 'ip',
    })
  }

  return null
}

/** Only a country code is known (e.g. Cloudflare free plan): its capital is a last resort. */
function fromEdgeCountry(req) {
  const cfCountry = cloudflareCountry(req)
  const country = cfCountry || header(req, 'x-vercel-ip-country').toUpperCase()
  if (country && COUNTRY_FALLBACK[country]) {
    // Never pair a city header with capital coordinates: the name would lie about the forecast shown.
    const fallback = COUNTRY_FALLBACK[country]
    return buildResult({
      name: fallback.name,
      lat: fallback.lat,
      lon: fallback.lon,
      country,
      region: null,
      city: fallback.name,
      source: cfCountry ? 'cloudflare-country' : 'vercel-country',
      accuracy: 'country',
    })
  }

  return null
}

const lookups = new Map<string, { startedAt: number; answer: Promise<any> }>()

/** A failed lookup is forgotten at once, so that the next request tries again. */
function lookUp(ip: string): Promise<any> {
  const known = lookups.get(ip)
  const age = known ? Date.now() - known.startedAt : Infinity
  if (known && age >= 0 && age < LOOKUP_SHARED_MS) return known.answer

  const answer = askGeoJs(ip)
  lookups.delete(ip)
  while (lookups.size >= MAX_SHARED_LOOKUPS) lookups.delete(lookups.keys().next().value as string)
  lookups.set(ip, { startedAt: Date.now(), answer })
  answer.catch(() => {
    if (lookups.get(ip)?.answer === answer) lookups.delete(ip)
  })
  return answer
}

async function askGeoJs(ip: string) {
  const response = await fetch(`https://get.geojs.io/v1/ip/geo/${encodeURIComponent(ip)}.json`, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(IP_LOOKUP_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`geojs ${response.status}`)
  return response.json()
}

async function fromGeoJs(ip, expectedCountry) {
  // Bare /v1/ip/geo.json geolocates this server's egress IP (the VPS), not the visitor.
  if (!ip) return null

  const data = await lookUp(ip)
  const lat = finiteNumber(data.latitude)
  const lon = finiteNumber(data.longitude)
  if (lat == null || lon == null) return null

  // Another country means that a proxy's address was looked up. Weather for the wrong country is worse than a capital.
  const foundCountry = clean(data.country_code).toUpperCase()
  if (expectedCountry && foundCountry && foundCountry !== expectedCountry) return null

  const city = clean(data.city)
  const region = clean(data.region)
  const country = clean(data.country) || clean(data.country_code)?.toUpperCase()

  return buildResult({
    name: city || 'Přibližná poloha',
    lat,
    lon,
    country: country || null,
    region: region || null,
    city: city || null,
    source: 'geojs',
    accuracy: 'ip',
  })
}

function clean(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Where the visitor probably is, or null. The address is only looked up when the edge does not know. */
export async function locateVisitor(req) {
  const edge = fromEdgeCoordinates(req)
  if (edge) return edge
  const ipGeo = await fromGeoJs(visitorIp(req.headers), cloudflareCountry(req)).catch(() => null)
  return ipGeo || fromEdgeCountry(req)
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Cache-Control', 'private, max-age=300')
  if (req.method === 'OPTIONS') return res.status(204).end()

  const place = await locateVisitor(req)
  if (place) return res.status(200).json(place)

  return res.status(404).json({
    error: 'Polohu z IP se nepodařilo odhadnout.',
  })
}
