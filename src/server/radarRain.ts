import { ECHO_FEATURES, STEP_MINUTES, echoLogOdds, type RadarRain } from '../utils/rainNowcast'
import { createDataset } from './dataset'
import { readTar } from './radarImage'
import { ALOFT, CLASS_WIDTH_DBZ, dbzOf, isMeasured, mapPoint, meanAround, readRadarMap, type Point } from './radarMap'
import { echoMotion } from './radarMotion'

const BASE = 'https://opendata.chmi.cz/meteorology/weather/radar/composite/'
const MINUTE_MS = 60_000
const PICTURE_INTERVAL_MS = 5 * MINUTE_MS
/** ČHMÚ publishes a picture within about a minute, so one older than this means an outage. */
const MAX_PICTURE_AGE_MS = 20 * MINUTE_MS
/** Radar only improves the page. Without a picture in memory a visitor waits no longer than for the other sources. */
const MAX_WAIT_MS = 1000

// 8 dBZ. Against 255 gauges in December 2026 a ten-minute-old picture with this rule was right in 77 % of the rain it
// reported and found 74 % of all rain.
const RAIN_LEVEL = 2
const RAIN_RADIUS_KM = 3
const RAIN_SHARE = 0.5

/** ČHMÚ moves the picture ahead by 10 to 60 minutes; the second hour carries its last one on. */
const FORECAST_PICTURES = 6
const FORECAST_STEPS = 12
const MOTION_PICTURE = 3

type RadarPicture = { observedAt: number; map: Uint8Array }
/** `maps` starts with the measured picture and continues in steps of ten minutes. */
type RadarForecast = { picture: RadarPicture; maps: Uint8Array[] }

function stamp(time: number) {
  const digits = new Date(time).toISOString().replace(/\D/g, '')
  return `${digits.slice(0, 8)}.${digits.slice(8, 12)}`
}

async function download(path: string, signal: AbortSignal) {
  const response = await fetch(`${BASE}${path}`, { signal })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`ČHMÚ radar ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

/** File names follow the clock, so the newest one is asked for directly instead of reading a list of 2,300 files. */
async function loadNewest(previous: RadarPicture | null, signal: AbortSignal): Promise<RadarPicture> {
  const newest = Math.floor(Date.now() / PICTURE_INTERVAL_MS) * PICTURE_INTERVAL_MS
  for (let observedAt = newest; observedAt >= newest - MAX_PICTURE_AGE_MS; observedAt -= PICTURE_INTERVAL_MS) {
    if (previous?.observedAt === observedAt) return previous
    const file = await download(`maxz/png_masked/pacz2gmaps3.z_max3d.${stamp(observedAt)}.0.png`, signal)
    if (file) return { observedAt, map: readRadarMap(file) }
  }
  throw new Error('ČHMÚ has not published a radar picture for 20 minutes.')
}

export const radarPicture = createDataset({ ttlMs: MINUTE_MS, keepOnErrorMs: MAX_PICTURE_AGE_MS, load: loadNewest })

async function loadForecast(previous: RadarForecast | null, signal: AbortSignal): Promise<RadarForecast> {
  const picture = await radarPicture.current()
  if (previous?.picture === picture) return previous
  const archive = await download(`fct_maxz/png_masked/pacz2gmaps3.fct_z_max.${stamp(picture.observedAt)}.ft60s10.tar`, signal)
  if (!archive) throw new Error('ČHMÚ has not published this radar forecast yet.')
  const files = readTar(archive)
  const maps = [picture.map]
  for (let lead = STEP_MINUTES; lead <= FORECAST_PICTURES * STEP_MINUTES; lead += STEP_MINUTES) {
    const file = files.get(`pacz2gmaps3.fct_z_max.${stamp(picture.observedAt + lead * MINUTE_MS)}.${lead}.png`)
    if (!file) throw new Error(`ČHMÚ radar forecast lacks minute ${lead}.`)
    maps.push(readRadarMap(file))
  }
  return { picture, maps }
}

export const radarForecast = createDataset({ ttlMs: MINUTE_MS, keepOnErrorMs: MAX_PICTURE_AGE_MS, load: loadForecast })

/** What a dataset has within the time a visitor may wait, or null. Never rejects. */
async function withoutLongWait<T>(value: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const patience = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, MAX_WAIT_MS, null)
  })
  const result = await Promise.race([value.catch(() => null), patience])
  clearTimeout(timer)
  return result
}

function isYoung(picture: RadarPicture) {
  return Date.now() - picture.observedAt <= MAX_PICTURE_AGE_MS
}

/**
 * Whether the newest ČHMÚ radar picture shows rain at the place. Null when the place is outside the picture or
 * there is no usable one, which is not the same as dry.
 */
export async function radarRainNow(lat: number, lon: number): Promise<{ observedAt: string; raining: boolean } | null> {
  const picture = await withoutLongWait(radarPicture.current())
  if (!picture || !isYoung(picture)) return null
  const point = mapPoint(lat, lon)
  if (!isMeasured(picture.map, point)) return null
  const reachesGround = (level: number) => (level >= RAIN_LEVEL && level < ALOFT ? 1 : 0)
  return {
    observedAt: new Date(picture.observedAt).toISOString(),
    raining: meanAround(picture.map, point, RAIN_RADIUS_KM, reachesGround) >= RAIN_SHARE,
  }
}

const HAIL_DBZ = 54

/** Marshall-Palmer rain rate for the middle of an echo class. Above 54 dBZ it is hail that reflects, not more water. */
function mmPerHour(level: number) {
  const dbz = dbzOf(level)
  if (dbz < ECHO_FEATURES[0].dbz) return 0
  return (10 ** (Math.min(dbz + CLASS_WIDTH_DBZ / 2, HAIL_DBZ) / 10) / 200) ** (1 / 1.6)
}

const RATE_RADIUS_KM = 3

function echoAt(map: Uint8Array, point: Point) {
  return {
    shares: ECHO_FEATURES.map(({ dbz, radiusKm }) => meanAround(map, point, radiusKm, (level) => (dbzOf(level) >= dbz ? 1 : 0))),
    mmPerHour: meanAround(map, point, RATE_RADIUS_KM, mmPerHour),
  }
}

/** The numbers travel to every browser. */
function round(value: number) {
  return Math.round(value * 100) / 100
}

function upstream({ col, row }: Point, motion: Point, minutes: number): Point {
  return { col: Math.round(col - motion.col * minutes), row: Math.round(row - motion.row * minutes) }
}

/**
 * Echo expected over the place in ten-minute steps for up to two hours. It ends early where the echo would have to come
 * from outside the picture: nobody has measured what is there, so calling it dry would be a guess.
 */
function echoAhead({ picture, maps }: RadarForecast, point: Point): RadarRain {
  const motion = echoMotion(picture.map, maps[MOTION_PICTURE], MOTION_PICTURE * STEP_MINUTES, point)
  const echoes: ReturnType<typeof echoAt>[] = []
  for (let index = 0; index <= FORECAST_STEPS; index += 1) {
    if (!isMeasured(picture.map, upstream(point, motion, index * STEP_MINUTES))) break
    const beyond = Math.max(0, index - FORECAST_PICTURES) * STEP_MINUTES
    echoes.push(echoAt(maps[Math.min(index, FORECAST_PICTURES)], upstream(point, motion, beyond)))
  }
  const mean = (a: number, b: number) => (a + b) / 2
  const steps = echoes.slice(1).map((end, index) => {
    const start = echoes[index]
    const shares = start.shares.map((share, feature) => mean(share, end.shares[feature]))
    return { logOdds: round(echoLogOdds(index, shares)), mmPerHour: round(mean(start.mmPerHour, end.mmPerHour)) }
  })
  return { observedAt: new Date(picture.observedAt).toISOString(), steps }
}

/** Radar's half of the rain nowcast for a place; `rainNowcast` adds the hourly forecast. Null as in `radarRainNow`. */
export async function radarRainAhead(lat: number, lon: number): Promise<RadarRain | null> {
  const forecast = await withoutLongWait(radarForecast.current())
  if (!forecast || !isYoung(forecast.picture)) return null
  const point = mapPoint(lat, lon)
  return isMeasured(forecast.picture.map, point) ? echoAhead(forecast, point) : null
}
