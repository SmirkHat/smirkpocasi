import { inflateRawSync } from 'node:zlib'
import { distanceMeters } from '../utils/locationPolicy'
import { inCzechia } from '../../handlers/coordinates'
import { pragueDayKey } from '../utils/hourlyForecast'
import { metersPerSecondToKmh, normalizeWmoWeatherCode, parsePragueTime } from '../utils/weatherMath'
import { createDataset } from './dataset'
import { MOSMIX_STATIONS } from './mosmixStations'
import { createParallelLimit } from './parallelLimit'

const FILES_URL = 'https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations'
const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
/** A run is issued every six hours and its file came out 73 to 80 minutes later in all eight runs seen. */
const NEXT_FILE_AFTER_ISSUE_MS = 7 * HOUR_MS + 25 * MINUTE_MS
const RETRY_FOR_NEXT_FILE_MS = 15 * MINUTE_MS
const KEEP_ON_ERROR_MS = 12 * HOUR_MS
/** The run issued at 21:00 UTC is the only one that begins before midnight in Prague, so it alone covers a whole day. */
const NIGHT_RUN_HOUR_MS = 21 * HOUR_MS
const PARALLEL_DOWNLOADS = 4

const STATIONS_PER_PLACE = 4
/** 100 m of altitude separate two places as much as 10 km. Among the settings tried at 20 stations, the errors barely differed. */
const KM_PER_METRE_OF_ALTITUDE = 0.1
const LAPSE_RATE = 0.0065
const KELVIN = 273.15

/** The page has no picture for sleet. Whether it is closer to rain or to snow, the temperature of the place tells later. */
const SLEET_AS_RAIN: Record<number, number> = { 68: 61, 69: 63, 83: 80, 84: 81 }
const RIME_FOG_AT_DWD = 49

function wmoCode(ww: number) {
  return ww === RIME_FOG_AT_DWD ? 48 : normalizeWmoWeatherCode(SLEET_AS_RAIN[ww] ?? ww)
}

const celsius = (kelvin: number) => kelvin - KELVIN

/** The names at DWD and the way from its units to ours. */
const ELEMENTS = {
  temperature: ['TTT', celsius],
  windSpeed: ['FF', metersPerSecondToKmh],
  precipitation: ['RR1c', Number],
  /** Chance of more than 0.1 mm in the hour, the least a gauge registers. */
  precipitationProbability: ['R101', Number],
  dewPoint: ['Td', celsius],
  windDirection: ['DD', Number],
  windGust: ['FX1', metersPerSecondToKmh],
  pressure: ['PPPP', (pascals: number) => pascals / 100],
  cloudCover: ['Neff', Number],
  visibility: ['VV', Number],
  weatherCode: ['ww', wmoCode],
} as const

export type Hour = Record<keyof typeof ELEMENTS, number | null>
export type StationForecast = { issuedAt: number; hours: Map<string, Hour> }

const ZIP_ENTRY = 0x04034b50
const ZIP_DIRECTORY = 0x02014b50
const ZIP_END = 0x06054b50
const ZIP_END_BYTES = 22
const DEFLATED = 8
/** A forecast unpacks to about 0.35 MB. */
const MAX_UNPACKED_BYTES = 5_000_000

/** A .kmz is a zip with one file. Its size is read from the directory at the end, the one in front of the data may be missing. */
export function unzipOnlyFile(zip: Buffer) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0 || zip.length < end + ZIP_END_BYTES || zip.readUInt32LE(end) !== ZIP_END) throw new Error('MOSMIX file is not a complete zip.')
  const directory = zip.readUInt32LE(end + 16)
  if (zip.readUInt32LE(directory) !== ZIP_DIRECTORY || zip.readUInt16LE(directory + 10) !== DEFLATED) throw new Error('Unexpected MOSMIX zip.')
  const size = zip.readUInt32LE(directory + 20)
  const entry = zip.readUInt32LE(directory + 42)
  if (zip.readUInt32LE(entry) !== ZIP_ENTRY) throw new Error('Unexpected MOSMIX zip.')
  const data = entry + 30 + zip.readUInt16LE(entry + 26) + zip.readUInt16LE(entry + 28)
  return inflateRawSync(zip.subarray(data, data + size), { maxOutputLength: MAX_UNPACKED_BYTES })
}

/** '-' stands for a missing value. */
function elementValues(kml: string, name: string) {
  const start = kml.indexOf(`dwd:elementName="${name}"`)
  if (start < 0) return []
  const from = kml.indexOf('<dwd:value>', start) + '<dwd:value>'.length
  const values = kml.slice(from, kml.indexOf('</dwd:value>', from)).trim().split(/\s+/)
  return values.map((value) => (value === '-' ? null : Number(value)))
}

/** Rain, its chance and gusts are stamped with the end of their hour, as in DWD's definition "during the last hour". */
export function parseMosmix(kml: string): StationForecast {
  const issuedAt = Date.parse(/<dwd:IssueTime>([^<]+)</.exec(kml)?.[1] ?? '')
  const times = [...kml.matchAll(/<dwd:TimeStep>([^<]+)</g)].map(([, time]) => new Date(time).toISOString())
  const columns = Object.entries(ELEMENTS).map(([element, [name, convert]]) => ({ element, values: elementValues(kml, name), convert }))
  if (!Number.isFinite(issuedAt) || !times.length || columns[0].values.length !== times.length) throw new Error('Unexpected MOSMIX forecast.')
  const hourAt = (row: number) =>
    Object.fromEntries(columns.map(({ element, values, convert }) => [element, values[row] == null ? null : convert(values[row])])) as Hour
  return { issuedAt, hours: new Map(times.map((time, row) => [time, hourAt(row)])) }
}

async function loadRun(id: string, run: string, signal: AbortSignal) {
  const response = await fetch(`${FILES_URL}/${id}/kml/MOSMIX_L_${run}_${id}.kmz`, { signal })
  if (!response.ok) throw new Error(`MOSMIX ${id}: ${response.status}`)
  return parseMosmix(unzipOnlyFile(Buffer.from(await response.arrayBuffer())).toString('latin1'))
}

export function startOfPragueDay(now: number) {
  return parsePragueTime(`${pragueDayKey(new Date(now))}T00:00`).getTime()
}

/** Name of the night run that today begins with, such as 2026122421. */
function nightRun() {
  const lastBeforeMidnight = Math.floor((startOfPragueDay(Date.now()) - NIGHT_RUN_HOUR_MS) / DAY_MS) * DAY_MS + NIGHT_RUN_HOUR_MS
  return new Date(lastBeforeMidnight).toISOString().slice(0, 13).replace(/\D/g, '')
}

function stationDatasets(id: string) {
  return {
    latest: createDataset<{ forecast: StationForecast; renewsAt: number }>({
      ttlMs: NEXT_FILE_AFTER_ISSUE_MS,
      renewsAt: ({ renewsAt }) => renewsAt,
      keepOnErrorMs: KEEP_ON_ERROR_MS,
      load: async (_previous, signal) => {
        const forecast = await loadRun(id, 'LATEST', signal)
        return { forecast, renewsAt: Math.max(Date.now() + RETRY_FOR_NEXT_FILE_MS, forecast.issuedAt + NEXT_FILE_AFTER_ISSUE_MS) }
      },
    }),
    night: createDataset<StationForecast>({
      ttlMs: 2 * DAY_MS,
      // By then the newest run has begun after midnight, and the hours before it have to come from the night one.
      renewsAt: ({ issuedAt }) => issuedAt + DAY_MS + NEXT_FILE_AFTER_ISSUE_MS,
      keepOnErrorMs: DAY_MS,
      load: (_previous, signal) => loadRun(id, nightRun(), signal),
    }),
  }
}

const stationFiles = new Map<string, ReturnType<typeof stationDatasets>>()

function filesOf(id: string) {
  const files = stationFiles.get(id) ?? stationDatasets(id)
  stationFiles.set(id, files)
  return files
}

async function stationForecast(id: string) {
  return (await filesOf(id).latest.current()).forecast
}

export type Place = { lat: number; lon: number; elevation: number }
export type WeightedForecast = { forecast: StationForecast; weight: number; warmer: number }

/** `farther` leaves out stations closer than so many km: what a place without its own station gets. */
export function stationsAround(place: Place, { farther = 0 } = {}) {
  return MOSMIX_STATIONS.map(([id, lat, lon, elevation]) => {
    const km = distanceMeters(place, { lat, lon }) / 1000
    const climb = elevation - place.elevation
    return { id, km, separation: Math.max(1, Math.hypot(km, climb * KM_PER_METRE_OF_ALTITUDE)), warmer: climb * LAPSE_RATE }
  })
    .filter(({ km }) => km >= farther)
    .sort((a, b) => a.separation - b.separation)
    .slice(0, STATIONS_PER_PLACE)
}

function weightedAverage(entries: { value: number | null; weight: number }[]) {
  const known = entries.filter((entry): entry is { value: number; weight: number } => entry.value !== null)
  const total = known.reduce((sum, { weight }) => sum + weight, 0)
  return total ? known.reduce((sum, { value, weight }) => sum + value * weight, 0) / total : null
}

/** Hours are matched by time, because a new file reaches the stations one after another. */
export function hoursOf(stations: WeightedForecast[]) {
  return [...new Set(stations.flatMap(({ forecast }) => [...forecast.hours.keys()]))].sort()
}

export function averageAt(stations: WeightedForecast[], time: string, read: (hour: Hour, warmer: number) => number | null) {
  return weightedAverage(
    stations.map(({ forecast, weight, warmer }) => {
      const hour = forecast.hours.get(time)
      return { value: hour ? read(hour, warmer) : null, weight }
    }),
  )
}

export function temperatureAt(stations: WeightedForecast[], time: string) {
  return averageAt(stations, time, ({ temperature }, warmer) => (temperature === null ? null : temperature + warmer))
}

/** Closer stations count more. */
export function blendStations(stations: WeightedForecast[]) {
  return hoursOf(stations).map((time) => ({
    time,
    temperature: temperatureAt(stations, time),
    windSpeed: averageAt(stations, time, ({ windSpeed }) => windSpeed),
    precipitation: averageAt(stations, time, ({ precipitation }) => precipitation),
  }))
}

/** DWD's statistically corrected station forecasts, up to ten days ahead, moved to the place. */
export async function fetchMosmix(place: Place, options?: { farther?: number }) {
  const settled = await Promise.allSettled(
    stationsAround(place, options).map(async ({ id, separation, warmer }) => ({
      forecast: await stationForecast(id),
      weight: 1 / separation ** 2,
      warmer,
    })),
  )
  const stations = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  if (!stations.length) throw new Error('No MOSMIX station answered.')
  return { steps: blendStations(stations) }
}

/** A station from midnight on, from the files in memory, or null while one of them is missing. */
function wholeDayAtHand(id: string, midnight: string): StationForecast | null {
  const { latest, night } = filesOf(id)
  const forecast = latest.atHand()?.forecast
  if (!forecast) return null
  const [firstHour] = forecast.hours.keys()
  if (firstHour <= midnight) return forecast
  // Without the hours that are over, the maximum of today would be the one of its evening.
  const earlier = night.atHand()
  return earlier && { issuedAt: forecast.issuedAt, hours: new Map([...earlier.hours, ...forecast.hours]) }
}

/** No Czech town or village is further than 64 km from the closest station. */
const REACH_KM = 70

function stationsInReach(place: Place) {
  const stations = stationsAround(place)
  return stations.some(({ km }) => km <= REACH_KM) ? stations : []
}

/** The stations of a place whose files are in memory, from `midnight` on. Nobody waits for a download here. */
export function wholeDaysAtHand(place: Place, midnight: string) {
  return stationsInReach(place).flatMap(({ id, separation, warmer }) => {
    const forecast = wholeDayAtHand(id, midnight)
    return forecast ? [{ forecast, weight: 1 / separation ** 2, warmer, fetchedAt: filesOf(id).latest.loadedAt()! }] : []
  })
}

/** Settles when every file that `wholeDaysAtHand` wants for the place has arrived or failed. */
export function mosmixArrival(place: Place) {
  return Promise.allSettled(stationsInReach(place).flatMap(({ id }) => [filesOf(id).latest.current(), filesOf(id).night.current()]))
}

/** All four stations of 99.97 % of the people in Czechia, and none that no Czech place uses. */
const PREWARMED_STATIONS = MOSMIX_STATIONS.filter(([, lat, lon]) => inCzechia(lat, lon)).map(([id]) => id)
const politely = createParallelLimit(PARALLEL_DOWNLOADS)
let warming: Promise<unknown> | null = null

async function refreshStation(id: string) {
  const { latest, night } = filesOf(id)
  await politely(latest.refreshAhead)
  const [firstHour] = latest.atHand()?.forecast.hours.keys() ?? []
  if (Date.parse(firstHour) > startOfPragueDay(Date.now())) await politely(night.refreshAhead)
}

/** Kept ready by the health check: a few files at a time, and only those that DWD should have renewed since. */
export function keepMosmixFresh() {
  warming ??= Promise.all(PREWARMED_STATIONS.map(refreshStation)).finally(() => {
    warming = null
  })
}
