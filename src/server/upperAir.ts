import { distanceKm } from '../../handlers/chmi'
import { inCzechia } from '../../handlers/coordinates'
import { numberOrNull } from '../utils/weatherMath'
import { createDataset } from './dataset'
import { withTimeout } from './fetchProvidersServer'

const ROOT = 'https://opendata.chmi.cz/meteorology/weather/'
const WIND = 'wind_profiles/recent/'
const MINUTE = 60_000
const WIND_AGE = 90 * MINUTE
const ASCENT_AGE = 15 * 60 * MINUTE

type Wind = { height: number; speed: number; direction: number }
type Sounding = { height: number; temperature: number; humidity: number }
type Profile<T> = { time: number; levels: T[] }
type Nearby<T> = Profile<T> & { station: string; distanceKm: number }
export type UpperAirData = { wind: Nearby<Wind> | null; sounding: Nearby<Sounding> | null }

async function read(path: string, signal: AbortSignal) {
  const response = await fetch(ROOT + path, { signal })
  if (!response.ok) throw new Error('ČHMÚ profile unavailable')
  return response.text()
}

function fresh(time: number, maxAge: number) {
  const age = Date.now() - time
  return age >= 0 && age < maxAge
}

// Select real observations. Gaps between measured levels can span several kilometres.
function sample<T extends { height: number }>(rows: T[]) {
  if (!rows.length) throw new Error('Empty profile')
  rows.sort((a, b) => a.height - b.height)
  const levels = [rows[0]]
  for (const target of [1000, 1500, 3000, 5000]) {
    const closest = rows.reduce((a, b) => Math.abs(a.height - target) <= Math.abs(b.height - target) ? a : b)
    if (closest.height > levels.at(-1)!.height + 150 && Math.abs(closest.height - target) < 300) levels.push(closest)
  }
  return levels
}

function windRows(csv: string): Wind[] {
  const lines = csv.trim().split(/\r?\n/)
  if (lines[1] !== 'H[km],VEL[m/s],DIR[deg]') return []
  return lines.slice(2).flatMap(line => {
    const [km, speed, direction] = line.split(',').map(numberOrNull)
    if (!(km > 0 && km < 10 && speed != null && speed >= 0 && speed < 150 && direction != null && direction >= 0 && direction <= 360)) return []
    return [{ height: Math.round(km * 1000), speed: Math.round(speed * 36) / 10, direction }]
  })
}

function soundingRows(csv: string): Sounding[] {
  const rows: Sounding[] = []
  for (const line of csv.split(/\r?\n/)) {
    const fields = line.split(',')
    if (fields.length !== 11) continue
    const height = numberOrNull(fields[2])
    if (height > 5300) break
    const temperature = numberOrNull(fields[4])
    const humidity = numberOrNull(fields[5])
    if (!(height > 0 && temperature != null && temperature > -100 && temperature < 60 && humidity != null && humidity >= 0 && humidity <= 100)) continue
    rows.push({ height: Math.round(height), temperature, humidity })
  }
  return rows
}

type WindFiles = Map<string, { time: number; paths: string[] }>
const windFiles = createDataset<WindFiles>({
  ttlMs: 5 * MINUTE,
  load: async (_, signal) => {
    const index = await read(WIND, signal)
    const files: WindFiles = new Map()
    for (const [, path, id, y, m, d, h, min] of index.matchAll(/href="(0-20000-0-(\d{5})-(\d{4})(\d\d)(\d\d)-(\d\d)(00|30)-[HL]\.csv)"/g)) {
      const time = Date.parse(`${y}-${m}-${d}T${h}:${min}:00Z`)
      if (!fresh(time, WIND_AGE)) continue
      const known = files.get(id)
      if (!known || known.time < time) files.set(id, { time, paths: [path] })
      else if (known.time === time) known.paths.push(path)
    }
    return files
  },
})

function profiler(id: string) {
  return createDataset<Profile<Wind>>({
    ttlMs: 5 * MINUTE, keepOnErrorMs: WIND_AGE,
    load: async (previous, signal) => {
      const file = (await windFiles.current()).get(id)
      if (!file) throw new Error('No recent wind profile')
      if (previous?.time === file.time) return previous
      const parts = await Promise.all(file.paths.map(path => read(WIND + path, signal).then(windRows).catch(() => [])))
      return { time: file.time, levels: sample(parts.flat()) }
    },
  })
}

function radiosonde(id: string) {
  const directory = `radiosounding/${id}/recent/ascent/`
  return createDataset<Profile<Sounding>>({
    ttlMs: 20 * MINUTE, keepOnErrorMs: ASCENT_AGE,
    load: async (previous, signal) => {
      const index = await read(directory, signal)
      let latest: { time: number; path: string } | undefined
      for (const [, path, y, m, d, slot, station, h, min, s] of index.matchAll(/href="((\d\d)(\d\d)(\d\d)(\d\d)_(Praha|Prostejov)_ascent_(\d\d)(\d\d)(\d\d)\.csv)"/g)) {
        if (station !== id) continue
        // The 00 UTC sounding usually launches around 23:15 on the preceding day.
        let time = Date.parse(`20${y}-${m}-${d}T${h}:${min}:${s}Z`)
        if (+h - +slot > 12) time -= 24 * 60 * MINUTE
        if (fresh(time, ASCENT_AGE) && (!latest || time > latest.time)) latest = { time, path }
      }
      if (!latest) throw new Error('No recent launch')
      if (previous?.time === latest.time) return previous
      const csv = await read(directory + latest.path, signal)
      return { time: latest.time, levels: sample(soundingRows(csv)) }
    },
  })
}

// ČHMÚ wind_profiles/meta1.csv and the launch coordinates in the first ascent record.
const profilers = [
  { station: 'Cheb', lat: 50.068333, lon: 12.391389, feed: profiler('11406') },
  { station: 'Doksany', lat: 50.45889, lon: 14.17, feed: profiler('11509') },
  { station: 'Temelín', lat: 49.197778, lon: 14.342222, feed: profiler('11538') },
  { station: 'Kuchařovice', lat: 48.881111, lon: 16.085278, feed: profiler('11698') },
]
const radiosondes = [
  { station: 'Praha-Libuš', lat: 50.0078, lon: 14.4469, feed: radiosonde('Praha') },
  { station: 'Prostějov', lat: 49.4525, lon: 17.1347, feed: radiosonde('Prostejov') },
]

type Site<T> = { station: string; lat: number; lon: number; feed: { current(): Promise<Profile<T>> } }

async function nearest<T>(sites: Site<T>[], lat: number, lon: number, maxAge: number) {
  const ranked = sites.map(site => ({ ...site, km: distanceKm(lat, lon, site.lat, site.lon) })).sort((a, b) => a.km - b.km)
  for (const { station, feed, km } of ranked) {
    if (km > 250) break
    const profile = await feed.current().catch(() => null)
    if (profile && fresh(profile.time, maxAge)) return { ...profile, station, distanceKm: Math.round(km) }
  }
  return null
}

export async function upperAir(lat: number, lon: number): Promise<UpperAirData | null> {
  if (!inCzechia(lat, lon)) return null
  const [wind, sounding] = await Promise.all([
    withTimeout(nearest(profilers, lat, lon, WIND_AGE), 4000, 'Wind profile').catch(() => null),
    withTimeout(nearest(radiosondes, lat, lon, ASCENT_AGE), 4000, 'Radiosonde').catch(() => null),
  ])
  return wind || sounding ? { wind, sounding } : null
}
