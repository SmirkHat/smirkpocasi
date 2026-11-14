import https from 'node:https'
import type { HourlyObservation } from './truth'

const DATA_BASE = 'https://opendata.shmu.sk/meteorology/climate/now/data'
const TIME_ZONE = 'Europe/Bratislava'
const REQUEST_TIMEOUT_MS = 30_000
// Slots are 6 hours apart and a restart may miss one, so this window covers the gap with margin.
const HOURS_BACK = 18
const PAUSE_BETWEEN_FILES_MS = 500
// File names are Bratislava wall-clock time. A station's minute of an hour sits in the file named
// a few minutes after that hour, phase-shifted per station, so a couple of offsets are tried.
const FILE_OFFSETS_MINUTES = [5, 10, 15]

const PLAUSIBLE = { t: [-50, 50], vie_pr_rych: [0, 30] }
const MS_PER_HOUR = 3_600_000

// SHMÚ OpenData presents a cert chain that some environments cannot verify (see handlers/shmu.ts).
const insecureAgent = new https.Agent({ rejectUnauthorized: false })

function plausibleNumber(element: 't' | 'vie_pr_rych', value: unknown) {
  if (value === '' || value === null || value === undefined) return null
  const number = Number(value)
  const [min, max] = PLAUSIBLE[element]
  return Number.isFinite(number) && number >= min && number <= max ? number : null
}

/** Folder is the compact local date, the file the dashed local timestamp, both without time zone. */
export function shmuFileUrl(utcMs: number, offsetMinutes: number) {
  const stamp = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs + offsetMinutes * 60_000))
  const parts = Object.fromEntries(stamp.map((part) => [part.type, part.value]))
  const date = `${parts.year}-${parts.month}-${parts.day}`
  return `${DATA_BASE}/${date.replaceAll('-', '')}/aws1min%20-%20${date}%20${parts.hour}-${parts.minute}-00.json`
}

async function fetchRows(url: string) {
  return new Promise<unknown[]>((resolve, reject) => {
    https
      .get(url, { agent: insecureAgent, timeout: REQUEST_TIMEOUT_MS }, (response) => {
        if ((response.statusCode ?? 500) >= 400) {
          response.resume()
          reject(new Error(`SHMÚ ${response.statusCode}`))
          return
        }
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          try {
            const json = JSON.parse(Buffer.concat(chunks).toString('utf8'))
            resolve(Array.isArray(json?.data) ? json.data : [])
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)))
          }
        })
      })
      .on('timeout', () => reject(new Error('SHMÚ timeout')))
      .on('error', reject)
  })
}

/**
 * SHMÚ's aws1min rows are minutes in UTC without a zone marker. Only the full-hour row is used:
 * the app's convention reads temperature and wind at the hour. Rain stays null, because zra_uhrn
 * is the minute's total, so a trustworthy hour sum would need all sixty rows of every hour.
 */
export function hourlyFromSnapshot(rows: unknown[], stationIds: Set<string>, hourMs: number) {
  const stamp = new Date(hourMs).toISOString().slice(0, 19)
  const observed = new Map<string, HourlyObservation>()
  for (const entry of rows) {
    const row = entry as { ind_kli?: unknown; minuta?: unknown; t?: unknown; vie_pr_rych?: unknown }
    const station = String(row.ind_kli ?? '')
    if (!stationIds.has(station) || String(row.minuta ?? '') !== stamp) continue
    observed.set(station, {
      temperature: plausibleNumber('t', row.t),
      wind: (() => {
        const wind = plausibleNumber('vie_pr_rych', row.vie_pr_rych)
        return wind === null ? null : Math.round(wind * 3.6 * 10) / 10
      })(),
      rain: null,
    })
  }
  return observed
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Reads the last full hours for every Slovak station, hour by hour, each hour from a shared file. */
export async function shmuObservedHours(stationIds: Set<string>, nowMs: number) {
  const lastFullHour = Math.floor(nowMs / MS_PER_HOUR) * MS_PER_HOUR
  const hours: number[] = []
  for (let hour = lastFullHour - HOURS_BACK * MS_PER_HOUR; hour < lastFullHour; hour += MS_PER_HOUR) hours.push(hour)

  const observed = new Map([...stationIds].map((id) => [id, new Map<number, HourlyObservation>()]))
  let failures = 0
  for (const hour of hours) {
    let missing = stationIds
    for (const offset of FILE_OFFSETS_MINUTES) {
      const rows = await fetchRows(shmuFileUrl(hour, offset)).catch(() => {
        failures += 1
        return null
      })
      if (rows) {
        for (const [id, values] of hourlyFromSnapshot(rows, missing, hour)) observed.get(id)!.set(hour / 1000, values)
        missing = new Set([...stationIds].filter((id) => !observed.get(id)!.has(hour / 1000)))
      }
      if (!missing.size) break
      await sleep(PAUSE_BETWEEN_FILES_MS)
    }
    await sleep(PAUSE_BETWEEN_FILES_MS)
  }
  if (failures >= hours.length * FILE_OFFSETS_MINUTES.length) throw new Error('SHMÚ data jsou nedostupná.')
  return observed
}
