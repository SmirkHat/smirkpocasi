import MOUNTAIN_AREAS from '../../data/mountain-areas.json'
import { distanceToRingKm, isInside, orpCodeAt, type Point } from '../../handlers/orpAreas'
import type { WrittenForecast } from '../utils/writtenForecast'
import { createDataset } from './dataset'
import { withTimeout } from './fetchProvidersServer'
import { createParallelLimit } from './parallelLimit'

const BASE = 'https://opendata.chmi.cz/meteorology/weather/forecast/now/'
/** A file starts with up to 250 kB of the outline of its region. The words take the last 5 kB. */
const LAST_BYTES = 16 * 1024
/** They take one or two tenths of a second. One that hangs must not hold up the others, nor the visitor who waits for them. */
const FILE_TIMEOUT_MS = 3000
/** Before the dataset gives up after ten seconds and throws away what has arrived. */
const LOAD_TIMEOUT_MS = 8000
/** Today, tonight and tomorrow for a region (CK), the next two days for a mountain range (CH). */
const FILE_RE = /href="(web_p(CK0|CKn|CK1|CH1|CH2)tx_(RP[A-Z]{2})_\d{6}(?:_CCA)?\.json)".*?(\d{2})-(\w{3})-(\d{4}) (\d{2}:\d{2})/g
const REGION_KINDS = ['CK0', 'CKn', 'CK1']
const MOUNTAIN_KINDS = ['CH1', 'CH2']
/** The weather itself and what it does to people. Wind, pressure and dispersion are left to the source. */
const SHOWN_FIELDS = ['textWeather', 'textMinimumTemperature', 'textMaximumTemperature', 'textSnow', 'textNewSnow', 'dangerousPhenomena']
const HOUR_MS = 60 * 60 * 1000
/** Regions are written for at about 6:00, 11:00 and 17:00. Anything older means that an issue was missed. */
const REGION_MAX_AGE_MS = 18 * HOUR_MS
/** Ranges once a day, between 12:30 and 16:45, so up to 28 hours pass from one issue to the next. */
const MOUNTAIN_MAX_AGE_MS = 30 * HOUR_MS
/** ČHMÚ draws the ranges along contour lines, which cuts out valleys such as Jeseník and summits on the border. */
const MOUNTAIN_REACH_KM = 1.5

/** Offices that write for the regions, by the first two digits of the district codes. */
const OFFICES: Record<number, string> = {
  11: 'RPPH', 21: 'RPSC', 31: 'RPCB', 32: 'RPPL', 41: 'RPKV', 42: 'RPUL', 51: 'RPLB',
  52: 'RPHK', 53: 'RPPU', 61: 'RPVY', 62: 'RPJM', 71: 'RPOL', 72: 'RPZL', 81: 'RPMS',
}

type Entry = { version: string; words: WrittenForecast }
type Entries = Map<string, Entry>

export function newestFiles(index: string) {
  const newest = new Map<string, { file: string; publishedAt: number }>()
  for (const [, file, kind, office, day, month, year, time] of index.matchAll(FILE_RE)) {
    const publishedAt = Date.parse(`${day} ${month} ${year} ${time} UTC`)
    const slot = `${kind} ${office}`
    // The day in the name starts again every month, and a correction has the same one.
    if (publishedAt >= (newest.get(slot)?.publishedAt ?? 0)) newest.set(slot, { file, publishedAt })
  }
  return newest
}

function sentence({ name, headline, displayText }: { name: string; headline: string | null; displayText: string }) {
  const text = name === 'textWeather' || !headline ? displayText.trim() : `${headline.trim()} ${displayText.trim()}`
  return /[.!?]$/.test(text) ? text : `${text}.`
}

/** Reads the end of a file. Anything but complete words throws. */
export function parseWords(tail: string): WrittenForecast {
  // The last brackets close what was opened in front of the words.
  const own = tail.slice(tail.lastIndexOf('"properties"')).replace(/\]\s*\}\s*\}\s*$/, '')
  const { properties } = JSON.parse(`{${own}`)
  const { startTime, endTime } = properties['headline-main']
  const field = (name: string) => properties.data.find((entry) => entry.name === name && entry.displayText?.trim())
  const headline = field('textIntro') ?? field('textHeadline')
  if (!headline || !field('textWeather') || ![startTime, endTime, properties.sent].every(Date.parse)) throw new Error('Incomplete words')
  return {
    // The range is misspelt in the files.
    place: properties.place.name.replace('Český a Slavskovský les', 'Český les a Slavkovský les'),
    from: startTime,
    to: endTime,
    issuedAt: properties.sent,
    headline: headline.displayText.trim(),
    text: SHOWN_FIELDS.flatMap((name) => field(name) ?? []).map(sentence).join(' '),
  }
}

async function load(previous: Entries | null, signal: AbortSignal): Promise<Entries> {
  const inTime = AbortSignal.any([signal, AbortSignal.timeout(LOAD_TIMEOUT_MS)])
  const get = async (path: string, init: RequestInit) => {
    const response = await fetch(BASE + path, { cache: 'no-store', ...init })
    if (!response.ok) throw new Error(`ČHMÚ forecast answered ${response.status}`)
    return response.text()
  }
  const getEnd = (file: string) =>
    get(file, { headers: { Range: `bytes=-${LAST_BYTES}` }, signal: AbortSignal.any([inTime, AbortSignal.timeout(FILE_TIMEOUT_MS)]) })
  const files = newestFiles(await get('', { signal: inTime }))
  const entries: Entries = new Map()
  const limited = createParallelLimit(6)
  await Promise.all(
    [...files].map(([slot, { file, publishedAt }]) =>
      limited(async () => {
        const version = `${file} ${publishedAt}`
        const known = previous?.get(slot)
        const words = known?.version === version ? known.words : await getEnd(file).then(parseWords).catch(() => null)
        // A file that fails is asked for again next time. Until then the older words stand, with their own time.
        const entry = words ? { version, words } : known
        if (entry) entries.set(slot, entry)
      }),
    ),
  )
  if (!entries.size) throw new Error('No words from ČHMÚ')
  return entries
}

// Every text says until when it holds, so an older copy is still true.
export const writtenForecasts = createDataset({ ttlMs: 10 * 60 * 1000, keepOnErrorMs: 12 * 60 * 60 * 1000, load })

function mountainOfficeAt(lat: number, lon: number) {
  const point: Point = [lon, lat]
  const reaches = ({ rings }: { rings: number[][][] }) =>
    rings.some((ring) => isInside(ring, point)) || rings.some((ring) => distanceToRingKm(ring, point) <= MOUNTAIN_REACH_KM)
  return MOUNTAIN_AREAS.find(reaches)?.office ?? null
}

function wordsFor(entries: Entries | null, district: number, lat: number, lon: number) {
  if (!entries) return []
  const now = Date.now()
  // Every text ends with the day it is about, however young it is.
  const written = (office: string | null, kinds: string[], maxAgeMs: number) =>
    kinds
      .flatMap((kind) => entries.get(`${kind} ${office}`)?.words ?? [])
      .filter(({ to, issuedAt }) => Date.parse(to) > now && now - Date.parse(issuedAt) < maxAgeMs)
  const mountains = written(mountainOfficeAt(lat, lon), MOUNTAIN_KINDS, MOUNTAIN_MAX_AGE_MS)
  // The words for a range say more about its places than those for the whole region, but they cover only days.
  const isReplaced = ({ from, to }: WrittenForecast) => mountains.some((day) => day.from <= from && to <= day.to)
  const region = written(OFFICES[Math.floor(district / 100)], REGION_KINDS, REGION_MAX_AGE_MS).filter((words) => !isReplaced(words))
  return [...region, ...mountains].sort((a, b) => Date.parse(a.from) - Date.parse(b.from))
}

/**
 * What ČHMÚ's meteorologists wrote for the region or mountain range of a place, in the order of time. Only the first
 * visitor of a fresh server has to wait for it, everybody else gets the copy in memory.
 */
export async function writtenForecastAt(lat: number, lon: number, maxWaitMs: number): Promise<WrittenForecast[]> {
  const district = orpCodeAt(lat, lon)
  if (district === null) return []
  return wordsFor(await withTimeout(writtenForecasts.current(), maxWaitMs, 'ČHMÚ words').catch(() => null), district, lat, lon)
}

/** The same from the words in memory. Nobody waits for a download here. */
export function writtenForecastAtHand(lat: number, lon: number): WrittenForecast[] {
  const district = orpCodeAt(lat, lon)
  return district === null ? [] : wordsFor(writtenForecasts.atHand(), district, lat, lon)
}
