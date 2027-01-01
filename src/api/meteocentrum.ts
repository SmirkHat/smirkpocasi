/**
 * Meteocentrum.cz as a data source.
 *
 * The site has no JSON forecast API: Nette renders every page on the server. Three things answer by machine —
 * `GET /json-hledat/{query}?type=Forecast` is the place search, `/meteogram/{slug}` carries the whole forecast as the
 * object its chart is drawn from, and `/predpoved-pocasi/{slug}` has the rest in its markup. This module turns them into
 * the shape the app reads. Everything was read off the live site on 31 December 2026; docs/meteocentrum-api.md
 * describes each endpoint.
 *
 * Nothing here fetches: the handler owns the network, so the parsing stays testable against recorded pages.
 */

const METEOCENTRUM_ORIGIN = 'https://www.meteocentrum.cz'
const FORECAST_PATH = '/predpoved-pocasi'
const OBSERVATION_PATH = '/aktualni-pocasi'
const SEARCH_PATH = '/json-hledat'
const METEOGRAM_PATH = '/meteogram'

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  deg: '°',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  sbquo: '‚',
  bdquo: '„',
  scaron: 'š',
  Scaron: 'Š',
  ccaron: 'č',
  Ccaron: 'Č',
  zcaron: 'ž',
  Zcaron: 'Ž',
  rcaron: 'ř',
  Rcaron: 'Ř',
  ecaron: 'ě',
  Ecaron: 'Ě',
  uring: 'ů',
  Uring: 'Ů',
  uacute: 'ú',
  Uacute: 'Ú',
  yacute: 'ý',
  Yacute: 'Ý',
  aacute: 'á',
  Aacute: 'Á',
  iacute: 'í',
  Iacute: 'Í',
  eacute: 'é',
  Eacute: 'É',
  oacute: 'ó',
  Oacute: 'Ó',
  nacute: 'ň',
  Nacute: 'Ň',
  tcaron: 'ť',
  Tcaron: 'Ť',
  dcaron: 'ď',
  Dcaron: 'Ď',
}

export function decodeEntities(value: string): string {
  return String(value ?? '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, code: string) => {
    if (code[0] === '#') {
      const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(point) ? String.fromCodePoint(point) : whole
    }
    return ENTITIES[code] ?? whole
  })
}

/** Text of a markup fragment: tags gone, entities decoded, whitespace collapsed. */
export function plainText(fragment: string): string {
  return decodeEntities(String(fragment ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function firstMatch(html: string, pattern: RegExp): string | null {
  const match = html.match(pattern)
  return match ? match[1] : null
}

/** "-1°C" → -1, "0,4 mm" → 0.4, "18 km/h" → 18. The first number of the text, minus sign included. */
export function parseNumber(value: unknown): number | null {
  const match = String(value ?? '').replace(/\s+/g, ' ').match(/-?\d+(?:[.,]\d+)?/)
  if (!match) return null
  const point = Number(match[0].replace(',', '.'))
  return Number.isFinite(point) ? point : null
}

/** "18 km/h" → { value: 18, unit: "km/h" }, "0/10" → { value: 0, unit: "10" }, "12°C" → unit "°C". */
function parseMeasure(value: unknown): { value: number | null; unit: string | null } {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  const match = text.match(/-?\d+(?:[.,]\d+)?\s*(°[A-Za-z]+|%|\/?[A-Za-z]+(?:\/[A-Za-z]+)?)/)
  return {
    value: parseNumber(text),
    unit: match ? match[1].replace(/^\//, '') : null,
  }
}

/** "50.08804N" → 50.08804, "14.42076E" → 14.42076 — the search API writes hemispheres as suffixes. */
export function parseSearchCoordinate(value: unknown): number | null {
  const match = String(value ?? '').match(/(-?\d+(?:\.\d+)?)\s*([NSEW])?/i)
  if (!match) return null
  const point = Number(match[1])
  if (!Number.isFinite(point)) return null
  const hemisphere = (match[2] || '').toUpperCase()
  return hemisphere === 'S' || hemisphere === 'W' ? -point : point
}

export type MeteocentrumPlace = {
  name: string
  slug: string
  placeId: string | null
  lat: number | null
  lon: number | null
  region: string | null
  district: string | null
  country: string | null
  countryCode: string | null
  timezone: string | null
  elevation: number | null
  population: number | null
  kind: string | null
  url: string
}

/** One item of `/json-hledat`, the only JSON the site returns. */
function searchPlace(item: any): MeteocentrumPlace | null {
  const link = String(item?.link_forecast || '')
  const slug = link.split('/').filter(Boolean).pop()
  if (!slug) return null
  return {
    name: item?.name_local || item?.name || slug,
    slug,
    placeId: item?.place_id ?? null,
    lat: parseSearchCoordinate(item?.lat),
    lon: parseSearchCoordinate(item?.lon),
    region: item?.adm_area1_local || item?.adm_area1 || null,
    district: item?.adm_area2_local || item?.adm_area2 || null,
    country: item?.country_local || item?.country || null,
    countryCode: item?.country_iso ?? null,
    timezone: item?.timezone ?? null,
    elevation: Number.isFinite(Number(item?.elevation)) ? Number(item.elevation) : null,
    population: Number.isFinite(Number(item?.population)) ? Number(item.population) : null,
    kind: item?.type ?? null,
    url: `${METEOCENTRUM_ORIGIN}${link}`,
  }
}

export function searchPlaces(payload: unknown): MeteocentrumPlace[] {
  if (!Array.isArray(payload)) return []
  return payload.map(searchPlace).filter((place): place is MeteocentrumPlace => Boolean(place))
}

/** Great-circle distance in kilometres — close names are told apart by where they are. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180
  const dLat = radians(b.lat - a.lat)
  const dLon = radians(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function nearestPlace(
  places: MeteocentrumPlace[],
  point: { lat: number; lon: number },
): MeteocentrumPlace | null {
  let best: MeteocentrumPlace | null = null
  let bestDistance = Infinity
  for (const place of places) {
    if (place.lat === null || place.lon === null) continue
    const distance = distanceKm(point, { lat: place.lat, lon: place.lon })
    if (distance < bestDistance) {
      bestDistance = distance
      best = place
    }
  }
  return best
}

/** Minutes east of UTC at that moment, read from the zone name the page carries. */
export function zoneOffsetMinutes(timeZone: string, epochMs: number): number {
  const label = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(epochMs)
    .find((part) => part.type === 'timeZoneName')?.value
  const match = String(label || '').match(/GMT([+-])(\d{2}):?(\d{2})?/)
  if (!match) return 0
  const minutes = Number(match[2]) * 60 + Number(match[3] || 0)
  return match[1] === '-' ? -minutes : minutes
}

/** "2026-12-31T14:00" read on the wall clock of a zone → epoch milliseconds. */
export function wallTimeToEpoch(timeZone: string, wallTime: string): number | null {
  const asUtc = Date.parse(`${wallTime.length === 16 ? `${wallTime}:00` : wallTime}Z`)
  if (!Number.isFinite(asUtc)) return null
  // Twice, so a wall time near a clock change lands on the side of it that it belongs to.
  const first = asUtc - zoneOffsetMinutes(timeZone, asUtc) * 60_000
  return asUtc - zoneOffsetMinutes(timeZone, first) * 60_000
}

/** The link of a day tab carries the day it shows, and the year the short date leaves out. */
function dayFromLinkDate(html: string): string | null {
  return firstMatch(html, /[?&]date=(\d{4}-\d{2}-\d{2})/)
}

const COMPASS: Record<string, number> = {
  N: 0,
  NNE: 23,
  NE: 45,
  ENE: 68,
  E: 90,
  ESE: 113,
  SE: 135,
  SSE: 158,
  S: 180,
  SSW: 203,
  SW: 225,
  WSW: 248,
  W: 270,
  WNW: 293,
  NW: 315,
  NNW: 338,
}

/** The wind arrow's file name carries the direction: 15-wind-SW2.svg → 225°. */
export function windDirectionFromIcon(path: string): number | null {
  const match = String(path ?? '').match(/15-wind-([A-Z]+)\d*\.svg/)
  return match ? COMPASS[match[1]] ?? null : null
}

export type MeteocentrumHour = {
  time: string | null
  at: number | null
  iconNumber: number | null
  condition: string | null
  temperature: number | null
  apparentTemperature: number | null
  precipitation: number | null
  precipitationUnit: string | null
  precipitationProbability: number | null
  windSpeed: number | null
  windUnit: string | null
  windGust: number | null
  windDirection: number | null
  cloudCover: number | null
  uvIndex: number | null
  pressure: number | null
  humidity: number | null
  groundTemperature: number | null
  /** Rain within 80 km, as the seven rows of characters the page draws: '#' where it rains. */
  rainSpot: string[] | null
}

/**
 * An hour row has five cells in a fixed order — time, icon, temperature with the felt one, rain with its probability,
 * wind with its gusts. Each is read by what it carries, not by its place, so a missing cell cannot shift the rest.
 */
function parseHourRow(row: string): MeteocentrumHour {
  const hour: MeteocentrumHour = {
    time: null,
    at: null,
    iconNumber: null,
    condition: null,
    temperature: null,
    apparentTemperature: null,
    precipitation: null,
    precipitationUnit: null,
    precipitationProbability: null,
    windSpeed: null,
    windUnit: null,
    windGust: null,
    windDirection: null,
    cloudCover: null,
    uvIndex: null,
    pressure: null,
    humidity: null,
    groundTemperature: null,
    rainSpot: null,
  }

  for (const cell of row.matchAll(/<td>([\s\S]*?)<\/td>/g)) {
    const body = cell[1]
    if (body.includes('alt="srážky"')) {
      const amounts = [...body.matchAll(/forecast-text-darker">\s*([^<]*?)\s*</g)].map((match) => parseMeasure(match[1]))
      hour.precipitation = amounts[0]?.value ?? null
      hour.precipitationUnit = amounts[0]?.unit ?? null
      hour.precipitationProbability = parseNumber(firstMatch(body, />\s*(-?[\d.,]+)\s*%/))
    } else if (body.includes('alt="vítr"')) {
      const speeds = [...body.matchAll(/(-?\d+(?:[.,]\d+)?)\s*(km\/h|m\/s)/g)].map((match) => match[1])
      hour.windSpeed = parseNumber(speeds[0])
      hour.windGust = parseNumber(speeds[1])
      hour.windUnit = (body.match(/(km\/h|m\/s)/) || [])[1] ?? null
      hour.windDirection = windDirectionFromIcon(body)
    } else if (body.includes('/ico/weather/')) {
      const icon = body.match(/\/weather\/(\d+)\.svg" alt="([^"]*)"/)
      hour.iconNumber = icon ? Number(icon[1]) : null
      hour.condition = icon ? decodeEntities(icon[2]) : null
    } else if (/<b>\d{1,2}:\d{2}<\/b>/.test(body)) {
      hour.time = firstMatch(body, /(\d{1,2}:\d{2})/)
    } else if (body.includes('°')) {
      const temperatures = [...body.matchAll(/>\s*(<b>)?\s*(-?\d+(?:[.,]\d+)?)\s*°[A-Za-z]\s*(<\/b>)?\s*</g)]
        .map((match) => parseNumber(match[2]))
      if (temperatures.length) {
        hour.temperature = temperatures[0]
        hour.apparentTemperature = temperatures[1] ?? null
      }
    }
  }

  return hour
}

/** The detail row under an hour: cloud cover, UV, pressure, humidity, ground temperature, the radar grid. */
function applyDetailRow(hour: MeteocentrumHour, row: string): void {
  const weather = firstMatch(row, /hourly-forecast-detail-col--weather">([\s\S]*?)<\/div>/)
  if (weather) hour.condition = plainText(weather)
  for (const cell of row.matchAll(/<th>([^<]*?)<\/th>\s*<td>([\s\S]*?)<\/td>/g)) {
    const label = plainText(cell[1]).toLowerCase().replace(/:$/, '')
    const value = parseNumber(cell[2])
    if (label === 'oblačnost') hour.cloudCover = value
    else if (label === 'uv index') hour.uvIndex = value
    else if (label === 'tlak') hour.pressure = value
    else if (label === 'vlhkost') hour.humidity = value
    else if (label === 'přízemní teplota') hour.groundTemperature = value
  }
  const spot = row.match(/drawRainSpot\("([^"]*)"/)
  if (spot) hour.rainSpot = spot[1].split('\\n').filter((line) => line.length > 0)
}

/**
 * The hourly table of the selected day. The page draws two of them: a three-hour one, then the hourly one, and only
 * the hourly one carries a detail row under each hour. A detail row holds a table of its own, so rows are cut apart by
 * where they start, never by the first `</tr>`.
 */
export function parseHours(html: string): MeteocentrumHour[] {
  const tables = [...html.matchAll(/<table class="hourly-forecast-table"/g)].map((match) => match.index ?? 0)
  const from = tables.length ? tables[tables.length - 1] : html.indexOf('<tr class="hourly-forecast-unit')
  if (from < 0) return []
  const table = html.slice(from)
  const rows = [...table.matchAll(/<tr class="hourly-forecast-(unit|detail)[^"]*">/g)]
  const hours: MeteocentrumHour[] = []
  let last: MeteocentrumHour | null = null
  rows.forEach((row, index) => {
    const start = row.index ?? 0
    const end = index + 1 < rows.length ? rows[index + 1].index ?? table.length : table.length
    const body = table.slice(start, end)
    if (row[1] === 'unit') {
      last = parseHourRow(body)
      hours.push(last)
    } else if (last) {
      applyDetailRow(last, body)
    }
  })
  return hours
}

export type MeteocentrumDay = {
  slug: string | null
  date: string | null
  label: string | null
  shortDate: string | null
  text: string | null
  iconNumber: number | null
  temperatureMax: number | null
  temperatureMin: number | null
  selected: boolean
}

/** The day tabs. The last of them is a link to the long-term forecast, which is no day. */
export function parseDays(html: string): MeteocentrumDay[] {
  const from = html.indexOf('class="weather-tabs"')
  if (from < 0) return []
  const block = html.slice(from)
  const list = block.slice(0, block.indexOf('</ul>'))
  return [...list.matchAll(/<li class="weather-tab([^"]*)"[^>]*>([\s\S]*?)<\/li>/g)]
    .filter((item) => !item[1].includes('weather-tab--link'))
    .map((item) => {
      const body = item[2]
      // The query of a tab link comes with `&amp;`, so the day it shows is read after decoding.
      const link = decodeEntities(firstMatch(body, /href="([^"]*)"/) ?? '')
      const icon = body.match(/\/weather\/(\d+)\.svg" alt="([^"]*)"/)
      return {
        slug: link ? firstMatch(link, /[?&]day=([a-z0-9-]+)/) : null,
        date: firstMatch(link, /[?&]date=(\d{4}-\d{2}-\d{2})/) ?? dayFromLinkDate(decodeEntities(body)),
        label: firstMatch(body, /weather-tab-day">([^<]*)</),
        shortDate: firstMatch(body, /weather-tab-date">([^<]*)</),
        text: icon ? decodeEntities(icon[2]) : null,
        iconNumber: icon ? Number(icon[1]) : null,
        temperatureMax: parseNumber(firstMatch(body, /weather-tab-degrees-primary">([^<]*)</)),
        temperatureMin: parseNumber(firstMatch(body, /weather-tab-degrees-secondary">([^<]*)</)),
        selected: item[1].includes('--active'),
      }
    })
}

export type MeteocentrumSeries = {
  /** First hour of the series, epoch milliseconds. */
  start: number | null
  timezone: string | null
  temperature: number[]
  precipitation: number[]
  snow: number[]
  wind: number[]
  precipitationUnit: string | null
  snowUnit: string | null
  windUnit: string | null
}

function numberList(html: string, name: string): number[] {
  const raw = firstMatch(html, new RegExp(`var ${name} = \\[([^\\]]*)\\]`))
  if (!raw) return []
  return raw
    .split(',')
    .map((part) => Number(part.trim()))
    .filter((part) => Number.isFinite(part))
}

/** The minichart's series: about six and a half days of hourly temperature, rain, snow and wind. */
export function parseSeries(html: string): MeteocentrumSeries {
  return {
    start: parseNumber(firstMatch(html, /var pointStart = (-?\d+)/)),
    timezone: firstMatch(html, /var placeTimezone = "([^"]*)"/),
    temperature: numberList(html, 'temperatureDataPerHour'),
    precipitation: numberList(html, 'rainDataPerHour'),
    snow: numberList(html, 'snowDataPerHour'),
    wind: numberList(html, 'windDataPerHour'),
    precipitationUnit: firstMatch(html, /var rainUnit = "([^"]*)"/),
    snowUnit: firstMatch(html, /var snowUnit = "([^"]*)"/),
    windUnit: firstMatch(html, /var windUnit = "([^"]*)"/),
  }
}

export type MeteocentrumNowcast = {
  summary: string | null
  /** One minute of the next hour: what share of the rain scale it fills, and its wall clock. */
  minutes: { time: string | null; at: number | null; level: number }[]
}

function parseNowcast(html: string): MeteocentrumNowcast {
  const summary = firstMatch(html, /class="actual-weather-summary">([\s\S]*?)<\/p>/)
  const starts = [...html.matchAll(/<div class="actual-weather-minute[^"]*">/g)].map((match) => match.index ?? 0)
  const minutes = starts.map((from, index) => {
    const cell = html.slice(from, index + 1 < starts.length ? starts[index + 1] : from + 400)
    const wall = firstMatch(cell, /<time datetime="([^"]*)"/)
    return {
      time: firstMatch(cell, /<time datetime="[^"]*">([^<]*)</),
      at: wall ? Date.parse(wall) : null,
      level: parseNumber(firstMatch(cell, /actual-weather-rain" style="height:\s*(-?[\d.]+)%/)) ?? 0,
    }
  })
  return { summary: summary ? plainText(summary) : null, minutes }
}

export type MeteocentrumForecast = {
  place: {
    name: string | null
    slug: string
    region: string | null
    country: string | null
    timezone: string
    url: string
  }
  updated: { text: string | null; at: number | null }
  alerts: { title: string | null; text: string }[]
  current: {
    at: number | null
    time: string | null
    temperature: number | null
    condition: string | null
    iconNumber: number | null
  }
  nowcast: MeteocentrumNowcast
  days: MeteocentrumDay[]
  hours: MeteocentrumHour[]
  series: MeteocentrumSeries
  summary: { text: string | null; comment: string | null; author: string | null }
  sun: { sunrise: string | null; sunset: string | null }
  bio: string | null
  prophecy: string | null
  nearby: {
    stations: { name: string; temperature: number | null; url: string }[]
    places: { name: string; slug: string }[]
  }
  radarUrl: string
}

function withTimes(hours: MeteocentrumHour[], date: string | null, timezone: string): MeteocentrumHour[] {
  if (!date) return hours
  for (const hour of hours) {
    hour.at = hour.time ? wallTimeToEpoch(timezone, `${date}T${hour.time.padStart(5, '0')}`) : null
  }
  return hours
}

function parseUpdated(html: string, timezone: string, now: number): { text: string | null; at: number | null } {
  const raw = firstMatch(html, /aktualizována\s+([^<.]*)\./)
  if (!raw) return { text: null, at: null }
  const text = plainText(raw)
  const clock = text.match(/(\d{1,2}:\d{2})/)
  if (!clock) return { text, at: null }
  const word = (text.match(/^(dnes|včera|zítra)/i)?.[1] || 'dnes').toLowerCase()
  const shift = { dnes: 0, včera: -1, zítra: 1 }[word] ?? 0
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, dateStyle: 'short' }).format(
    new Date(now + shift * 86_400_000),
  )
  return { text, at: wallTimeToEpoch(timezone, `${local}T${clock[1].padStart(5, '0')}`) }
}

/** Everything the forecast page carries, in the shape the app reads. */
export function parseForecastPage(html: string, options: { slug: string; now?: number }): MeteocentrumForecast {
  const now = options.now ?? Date.now()
  const timezone = firstMatch(html, /var placeTimezone = "([^"]*)"/) || 'Europe/Prague'

  const crumbs = html.slice(html.indexOf('class="breadcrumbs"'))
  const crumbList = crumbs.slice(0, crumbs.indexOf('</ul>'))
  const linked = [...crumbList.matchAll(/<a class="breadcrumbs-link" href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)]
    .filter((match) => match[1] !== '/')
    .map((match) => plainText(match[2]))
  const title = firstMatch(html, /<h1 class="content-title[^"]*">([\s\S]*?)<\/h1>/)
  const name = title ? plainText(title).replace(/^Předpověď počasí\s+/, '') : null

  const nowBlock = html.slice(html.indexOf('class="actual-weather-now"'))
  const currentTime = firstMatch(nowBlock, /<time datetime="([^"]*)"/)
  const icon =
    nowBlock.match(/class="actual-weather-icon">[\s\S]*?\/weather\/(\d+)\.svg" alt="([^"]*)"/) ??
    html.match(/hourly-forecast-icon"><img src="[^"]*\/weather\/(\d+)\.svg" alt="([^"]*)"/)

  const alerts = [...html.matchAll(/<div class="alert">([\s\S]*?)<div class="alert-link">/g)].map((match) => ({
    title: firstMatch(match[1], /<strong>([\s\S]*?)<\/strong>/) ? plainText(firstMatch(match[1], /<strong>([\s\S]*?)<\/strong>/) as string) : null,
    text: plainText(match[1]),
  }))

  const messageStart = html.indexOf('class="hp-weather-message"')
  const message = messageStart < 0 ? '' : html.slice(messageStart, html.indexOf('hp-weather-additional-info', messageStart))
  const paragraphs = [...message.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((match) => plainText(match[1]))
  const comment = paragraphs.find((paragraph) => paragraph.startsWith('Komentář meteorologa:')) ?? null

  const days = parseDays(html)
  const selected = days.find((day) => day.selected) ?? days[0] ?? null
  const hours = withTimes(parseHours(html), selected?.date ?? dayFromLinkDate(html), timezone)

  const stations = [
    ...html.matchAll(/<a href="(\/meteostanice\/[^"]*)" class="nearby-station-link"[^>]*>\s*<span>([^<]*)<\/span>\s*<strong class="nearby-station-temperature">([^<]*)<\/strong>/g),
  ].map((match) => ({
    name: decodeEntities(match[2]),
    temperature: parseNumber(match[3]),
    url: `${METEOCENTRUM_ORIGIN}${match[1]}`,
  }))

  const placesFrom = html.indexOf('Předpověď počasí pro okolí')
  const placesBlock = placesFrom < 0 ? '' : html.slice(placesFrom)
  const placesList = placesBlock.slice(placesBlock.indexOf('<ul'), placesBlock.indexOf('</ul>'))
  const places = [...placesList.matchAll(/href="\/predpoved-pocasi\/([^"?]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((match) => ({
    name: plainText(match[2]),
    slug: match[1],
  }))

  const bio = firstMatch(html, /hp-weather-bio">([\s\S]*?)<\/div>/)
  const prophecy = firstMatch(html, /hp-weather-prophecy">([\s\S]*?)<\/div>/)

  return {
    place: {
      name: name || linked[linked.length - 1] || null,
      slug: options.slug,
      region: linked[1] ?? null,
      country: linked[0] ?? null,
      timezone,
      url: `${METEOCENTRUM_ORIGIN}${FORECAST_PATH}/${options.slug}`,
    },
    updated: parseUpdated(html, timezone, now),
    alerts,
    current: {
      at: currentTime ? Date.parse(currentTime) : null,
      time: currentTime,
      temperature: parseNumber(firstMatch(nowBlock, /actual-weather-temperature">([^<]*)</)),
      condition: icon ? decodeEntities(icon[2]) : null,
        iconNumber: icon ? Number(icon[1]) : null,
    },
    nowcast: parseNowcast(html),
    days,
    hours,
    series: parseSeries(html),
    summary: {
      text: paragraphs[0] ?? null,
      comment: comment ? comment.replace('Komentář meteorologa:', '').replace(/Meteorolog:.*$/, '').trim() : null,
      author: firstMatch(message, /weather-comment-author">[^<]*<a[^>]*>([\s\S]*?)<\/a>/)?.trim() || null,
    },
    sun: {
      sunrise: firstMatch(html, /hp-weather-sunrise">[\s\S]*?<span>([\s\S]*?)<\/span>/)?.trim() || null,
      sunset: firstMatch(html, /hp-weather-sunset">[\s\S]*?<span>([\s\S]*?)<\/span>/)?.trim() || null,
    },
    bio: bio ? plainText(bio).replace(/^BIO\s*:?\s*/, '') || null : null,
    prophecy: prophecy ? plainText(prophecy).replace(/^Pranostika\s*:?\s*/, '') || null : null,
    nearby: { stations, places },
    radarUrl: `${METEOCENTRUM_ORIGIN}/radar?source-placeid=${encodeURIComponent(options.slug)}`,
  }
}

export type MeteocentrumObservation = {
  measuredText: string | null
  temperature: number | null
  apparentTemperature: number | null
  condition: string | null
  iconNumber: number | null
  /** Value and unit of each row of the reading table: vítr, nárazy větru, tlak, vlhkost, oblačnost, rosný bod. */
  readings: Record<string, { value: number | null; unit: string | null }>
  windDirection: string | null
  sunrise: string | null
  sunset: string | null
  moonPhase: string | null
}

/** Rows of `<table class="actual-weather-table">`, which both the reading and the station page use. */
function parseReadings(html: string): Record<string, { value: number | null; unit: string | null }> {
  const from = html.indexOf('class="actual-weather-table"')
  if (from < 0) return {}
  const table = html.slice(from, html.indexOf('</table>', from))
  const readings: Record<string, { value: number | null; unit: string | null }> = {}
  for (const row of table.matchAll(/<th>([\s\S]*?)<\/th>\s*<td>([\s\S]*?)<\/td>/g)) {
    readings[plainText(row[1]).toLowerCase()] = parseMeasure(plainText(row[2]))
  }
  return readings
}

/** `/aktualni-pocasi/{slug}`: the site's own reading, with the fields the forecast page leaves out. */
export function parseObservationPage(html: string): MeteocentrumObservation {
  const icon = html.match(/actual-weather-icon--alternative">\s*<img src="[^"]*\/weather\/(\d+)\.svg" alt="([^"]*)"/)
  const feel = firstMatch(html, /actual-weather-temperature-feel">([^<]*)/)
  const direction = firstMatch(html, /<th>směr větru<\/th>\s*<td>([\s\S]*?)<\/td>/)
  return {
    measuredText: firstMatch(html, /Čas měření:\s*([^<]*?)\s*</)?.trim() ?? null,
    temperature: parseNumber(firstMatch(html, /class="actual-weather-temperature">([^<]*)/)),
    apparentTemperature: feel ? parseNumber(feel) : null,
    condition: icon ? decodeEntities(icon[2]) : null,
    iconNumber: icon ? Number(icon[1]) : null,
    readings: parseReadings(html),
    windDirection: direction ? plainText(direction) : null,
    sunrise: firstMatch(html, /Východ Slunce:\s*(?:<span>\s*(?:v\s*)?)?([\d:]{4,5})/),
    sunset: firstMatch(html, /Západ Slunce:\s*(?:<span>\s*(?:v\s*)?)?([\d:]{4,5})/),
    moonPhase: firstMatch(html, /Fáze Měsíce:\s*(?:<span>)?\s*([^<]*?)\s*</),
  }
}

/**
 * A JSON object that sits inside a script tag, cut out by matching braces. A string inside it may hold braces of its
 * own, so a quoted run is skipped whole, its escape pairs included. The meteogram page is one object of this kind.
 */
export function readJsonObject(text: string, from: number): string | null {
  const BACKSLASH = 92
  const start = text.indexOf('{', from)
  if (start < 0) return null
  let depth = 0
  let index = start
  while (index < text.length) {
    const char = text[index]
    if (char === '"') {
      index += 1
      while (index < text.length && text[index] !== '"') {
        if (text.charCodeAt(index) === BACKSLASH) index += 1
        index += 1
      }
    } else if (char === '{') {
      depth += 1
    } else if (char === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, index + 1)
    }
    index += 1
  }
  return null
}

export type MeteocentrumMeteogramPoint = {
  date: string
  weather: string | null
  icon: number | null
  summary: string | null
  temperature: number | null
  feels_like: number | null
  dew_point: number | null
  wind: { speed: number | null; gusts: number | null; dir: string | null; angle: number | null }
  cloud_cover: { total: number | null; low: number | null; middle: number | null; high: number | null }
  pressure: number | null
  precipitation: { total: number | null; type: string | null; convective: number | null; rainspot: string | null }
  probability: { precipitation: number | null; storm: number | null; freeze: number | null }
  uv_index: number | null
  humidity: number | null
  visibility: number | null
  [key: string]: unknown
}

export type MeteocentrumMeteogram = {
  lat: string | null
  lon: string | null
  elevation: number | null
  /** "UTC" — every date in the payload is written on that clock. */
  timezone: string | null
  units: string | null
  current: unknown
  minutely: unknown
  hourly: { data: MeteocentrumMeteogramPoint[] }
  daily: unknown
  alerts: unknown
}

/**
 * `/meteogram/{slug}` carries the forecast as the JSON its chart is drawn from — the same object Meteosource returns
 * from `/v1/{tier}/point`, with `current`, `minutely` and `daily` left empty and 161 hours filled in. Wind is in m/s,
 * visibility in km, pressure in hPa; `date` is UTC to the hour.
 */
export function parseMeteogramPage(html: string): MeteocentrumMeteogram | null {
  const at = html.indexOf('meteogramData')
  if (at < 0) return null
  const raw = readJsonObject(html, at)
  if (!raw) return null
  try {
    const data = JSON.parse(raw)
    if (!Array.isArray(data?.hourly?.data)) return null
    return data as MeteocentrumMeteogram
  } catch {
    return null
  }
}

export const meteocentrumUrls = {
  /** `day` is dnes, zitra, a weekday name, or an ISO date — all four were answered on the live site. */
  forecast: (slug: string, day?: string) =>
    `${METEOCENTRUM_ORIGIN}${FORECAST_PATH}/${encodeURIComponent(slug)}${day ? `/${encodeURIComponent(day)}` : ''}`,
  observation: (slug: string) => `${METEOCENTRUM_ORIGIN}${OBSERVATION_PATH}/${encodeURIComponent(slug)}`,
  search: (query: string) => `${METEOCENTRUM_ORIGIN}${SEARCH_PATH}/${encodeURIComponent(query)}?type=Forecast`,
  meteogram: (slug: string) => `${METEOCENTRUM_ORIGIN}${METEOGRAM_PATH}/${encodeURIComponent(slug)}`,
}
