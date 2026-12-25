import { inflateRawSync } from 'node:zlib'
import { distanceMeters } from '../utils/locationPolicy'
import { metersPerSecondToKmh } from '../utils/weatherMath'
import { createDataset } from './dataset'
import { MOSMIX_STATIONS } from './mosmixStations'

const FILES_URL = 'https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations'
const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
/** A run is issued every six hours and its file came out 73 to 80 minutes later in all eight runs seen. */
const NEXT_FILE_AFTER_ISSUE_MS = 7 * HOUR_MS + 25 * MINUTE_MS
const RETRY_FOR_NEXT_FILE_MS = 15 * MINUTE_MS
const KEEP_ON_ERROR_MS = 12 * HOUR_MS

const STATIONS_PER_PLACE = 4
/** 100 m of altitude separate two places as much as 10 km. Among the settings tried at 20 stations, the errors barely differed. */
const KM_PER_METRE_OF_ALTITUDE = 0.1
const LAPSE_RATE = 0.0065
const KELVIN = 273.15

type Hour = { temperature: number | null; windSpeed: number | null; precipitation: number | null }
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

/** Rain is stamped with the end of its hour, as in DWD's definition "during the last hour". */
export function parseMosmix(kml: string): StationForecast {
  const issuedAt = Date.parse(/<dwd:IssueTime>([^<]+)</.exec(kml)?.[1] ?? '')
  const times = [...kml.matchAll(/<dwd:TimeStep>([^<]+)</g)].map(([, time]) => new Date(time).toISOString())
  const temperature = elementValues(kml, 'TTT')
  const wind = elementValues(kml, 'FF')
  const rain = elementValues(kml, 'RR1c')
  if (!Number.isFinite(issuedAt) || !times.length || temperature.length !== times.length) throw new Error('Unexpected MOSMIX forecast.')
  return {
    issuedAt,
    hours: new Map(
      times.map((time, index) => [
        time,
        {
          temperature: temperature[index] === null ? null : temperature[index] - KELVIN,
          windSpeed: metersPerSecondToKmh(wind[index] ?? null),
          precipitation: rain[index] ?? null,
        },
      ]),
    ),
  }
}

async function loadStation(id: string, signal: AbortSignal) {
  const response = await fetch(`${FILES_URL}/${id}/kml/MOSMIX_L_LATEST_${id}.kmz`, { signal })
  if (!response.ok) throw new Error(`MOSMIX ${id}: ${response.status}`)
  const forecast = parseMosmix(unzipOnlyFile(Buffer.from(await response.arrayBuffer())).toString('latin1'))
  return { forecast, freshForMs: Math.max(RETRY_FOR_NEXT_FILE_MS, forecast.issuedAt + NEXT_FILE_AFTER_ISSUE_MS - Date.now()) }
}

function stationDataset(id: string) {
  return createDataset<Awaited<ReturnType<typeof loadStation>>>({
    ttlMs: ({ freshForMs }) => freshForMs,
    keepOnErrorMs: KEEP_ON_ERROR_MS,
    load: (_previous, signal) => loadStation(id, signal),
  })
}

const datasets = new Map<string, ReturnType<typeof stationDataset>>()

async function stationForecast(id: string) {
  const dataset = datasets.get(id) ?? stationDataset(id)
  datasets.set(id, dataset)
  return (await dataset.current()).forecast
}

type Place = { lat: number; lon: number; elevation: number }
type WeightedForecast = { forecast: StationForecast; weight: number; warmer: number }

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

/** Closer stations count more. Hours are matched by time, because a new file reaches the stations one after another. */
export function blendStations(stations: WeightedForecast[]) {
  const times = [...new Set(stations.flatMap(({ forecast }) => [...forecast.hours.keys()]))].sort()
  return times.map((time) => {
    const average = (read: (hour: Hour, warmer: number) => number | null) =>
      weightedAverage(
        stations.map(({ forecast, weight, warmer }) => {
          const hour = forecast.hours.get(time)
          return { value: hour ? read(hour, warmer) : null, weight }
        }),
      )
    return {
      time,
      temperature: average(({ temperature }, warmer) => (temperature === null ? null : temperature + warmer)),
      windSpeed: average(({ windSpeed }) => windSpeed),
      precipitation: average(({ precipitation }) => precipitation),
    }
  })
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
