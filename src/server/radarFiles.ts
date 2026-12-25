import { readTar } from './radarImage'

const BASE = 'https://opendata.chmi.cz/meteorology/weather/radar/composite/'
const MINUTE_MS = 60_000
export const PICTURE_INTERVAL_MS = 5 * MINUTE_MS
export const FORECAST_LEADS_MIN = [10, 20, 30, 40, 50, 60]
/** A picture and its forecast come out seconds after the time in their name; nobody asks before that. */
const PUBLISHED_AFTER_MS = 10_000
/** The radar page plays three hours. An open page may ask for a little more, and nothing older exists for it. */
const OLDEST_MS = 4 * 60 * MINUTE_MS
const DOWNLOAD_TIMEOUT_MS = 8000
const SHARE_PENDING_MS = 3000
/** Files never change once published. Enough for three hours of measurements and forecasts, about 9 MB. */
const MAX_IMAGES = 260

const OBSERVATION_RE = /^pacz2gmaps3\.z_max3d\.(\d{8}\.\d{4})\.0\.png$/
const FORECAST_RE = /^pacz2gmaps3\.fct_z_max\.(\d{8}\.\d{4})\.(\d{1,2})\.png$/

type Upstream = { path: string; computedMs: number; unpack: (body: Buffer) => Map<string, Uint8Array> }

const images = new Map<string, Buffer>()
const pending = new Map<string, { startedAt: number; promise: Promise<void> }>()
const askAgainAt = new Map<string, number>()

/** `20261224.2215` in UTC, as ČHMÚ writes it in file names. */
function stampOf(timeMs: number) {
  const digits = new Date(timeMs).toISOString().replace(/\D/g, '')
  return `${digits.slice(0, 8)}.${digits.slice(8, 12)}`
}

function timeOf(stamp: string) {
  return Date.parse(stamp.replace(/^(\d{4})(\d\d)(\d\d)\.(\d\d)(\d\d)$/, '$1-$2-$3T$4:$5:00Z'))
}

export const observationFile = (timeMs: number) => `pacz2gmaps3.z_max3d.${stampOf(timeMs)}.0.png`
export const forecastFile = (computedMs: number, lead: number) =>
  `pacz2gmaps3.fct_z_max.${stampOf(computedMs + lead * MINUTE_MS)}.${lead}.png`

/** When ČHMÚ should have the picture after the given one, together with its forecast. */
export const nextPictureAt = (timeMs: number) => timeMs + PICTURE_INTERVAL_MS + PUBLISHED_AFTER_MS

export function isRadarFileName(file: string) {
  return OBSERVATION_RE.test(file) || FORECAST_RE.test(file)
}

/** The file at ČHMÚ that holds the image, or null for a time or lead that never exists there. */
function upstreamOf(file: string): Upstream | null {
  const observation = file.match(OBSERVATION_RE)
  if (observation) {
    return { path: `maxz/png_masked/${file}`, computedMs: timeOf(observation[1]), unpack: (body) => new Map([[file, body]]) }
  }
  const forecast = file.match(FORECAST_RE)
  const lead = Number(forecast?.[2])
  if (!forecast || !FORECAST_LEADS_MIN.includes(lead)) return null
  // A forecast comes in an archive named by the time it was computed.
  const computedMs = timeOf(forecast[1]) - lead * MINUTE_MS
  return { path: `fct_maxz/png_masked/pacz2gmaps3.fct_z_max.${stampOf(computedMs)}.ft60s10.tar`, computedMs, unpack: readTar }
}

function canExist({ computedMs }: Upstream) {
  const age = Date.now() - computedMs
  return computedMs % PICTURE_INTERVAL_MS === 0 && age >= PUBLISHED_AFTER_MS && age <= OLDEST_MS
}

function remember(file: string, image: Buffer) {
  images.delete(file)
  images.set(file, image)
  if (images.size > MAX_IMAGES) images.delete(images.keys().next().value as string)
}

function askAgainAfter({ path }: Upstream, waitMs: number) {
  const now = Date.now()
  for (const [known, time] of askAgainAt) if (time <= now) askAgainAt.delete(known)
  askAgainAt.set(path, now + waitMs)
}

function mayAsk({ path }: Upstream) {
  const time = askAgainAt.get(path)
  return time === undefined || Date.now() >= time || time - Date.now() > OLDEST_MS
}

async function download(upstream: Upstream) {
  // The later a file is already, the less it helps to ask every minute.
  let waitMs = Math.max(MINUTE_MS, Date.now() - upstream.computedMs)
  try {
    const response = await fetch(BASE + upstream.path, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
    if (response.status !== 404) waitMs = MINUTE_MS
    if (!response.ok) return
    for (const [name, image] of upstream.unpack(Buffer.from(await response.arrayBuffer()))) {
      // A copy, or every image would keep its whole archive in memory.
      if (upstreamOf(name)?.path === upstream.path) remember(name, Buffer.from(image))
    }
  } catch (error) {
    waitMs = MINUTE_MS
    console.error('ČHMÚ radar:', error instanceof Error ? error.message : String(error))
  } finally {
    // Also after a success, or an image missing from its archive would download it with every request.
    askAgainAfter(upstream, waitMs)
  }
}

/** One download for everybody who needs the file. Measured on the clock: a frozen instance has lost its timers. */
function downloadOnce(upstream: Upstream) {
  const running = pending.get(upstream.path)
  const age = running ? Date.now() - running.startedAt : 0
  if (running && age >= 0 && age < SHARE_PENDING_MS) return running.promise

  const promise = download(upstream).finally(() => {
    if (pending.get(upstream.path)?.promise === promise) pending.delete(upstream.path)
  })
  pending.set(upstream.path, { startedAt: Date.now(), promise })
  return promise
}

/**
 * A picture of ČHMÚ's radar as it was published, or null when there is none (yet). The only place that downloads them,
 * for the radar page as well as for the rain now and ahead.
 */
export async function radarImageFile(file: string): Promise<Buffer | null> {
  const upstream = upstreamOf(file)
  if (!upstream || !canExist(upstream)) return null
  if (!images.has(file) && mayAsk(upstream)) await downloadOnce(upstream)
  const image = images.get(file)
  if (!image) return null
  remember(file, image)
  return image
}
