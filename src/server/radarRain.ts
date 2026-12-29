import { ECHO_FEATURES, STEP_MINUTES, echoLogOdds, type RadarRain } from '../utils/rainNowcast'
import type { RadarRain as RadarNow } from '../utils/consensusCore'
import { createDataset, withoutLongWait } from './dataset'
import { FORECAST_LEADS_MIN, PICTURE_INTERVAL_MS, forecastFile, nextPictureAt, observationFile, radarImageFile } from './radarFiles'
import { ALOFT, CLASS_WIDTH_DBZ, dbzOf, isMeasured, isOnMap, mapPoint, meanAround, readRadarMap, type Point } from './radarMap'
import { echoMotion } from './radarMotion'
import { wetGaugeNear, wetGaugeNearAtHand } from './rainGauges'

const MINUTE_MS = 60_000
/** ČHMÚ publishes a picture within about a minute, so one older than this means an outage. */
const MAX_PICTURE_AGE_MS = 20 * MINUTE_MS

// 8 dBZ. Against 255 gauges in December 2026 a ten-minute-old picture with this rule was right in 77 % of the rain it
// reported and found 74 % of all rain.
const RAIN_LEVEL = 2
const RAIN_RADIUS_KM = 3
const RAIN_SHARE = 0.5
/**
 * Less than RAIN_SHARE is still no proof of a dry place. On 20-27 December 2026 at 434 ČHMÚ gauges above 2 °C, a gauge
 * caught rain within ten minutes in 40 % of the cases with echo on 10 to 50 % of the surroundings, and in 3 % of those
 * with no echo at all.
 */
const PARTLY_SHARE = 0.1
/**
 * Echo that does not reach the ground is no rain by itself, but drizzle often passes for it. With such echo over a
 * tenth of the surroundings, rain was caught in 29 % of the cases where a gauge within 25 km had some in its last hour,
 * and in 3 to 5 % where all of them were dry (same days and gauges). The same witness tells echo at the ground apart:
 * with it over half of the surroundings it was wet in 83 % of the cases, without it in 47 %.
 */
const ALOFT_SHARE = 0.1

/** ČHMÚ moves the picture ahead by 10 to 60 minutes; the second hour carries its last one on. */
const FORECAST_PICTURES = FORECAST_LEADS_MIN.length
const FORECAST_STEPS = 12
const MOTION_PICTURE = 3

type RadarPicture = { observedAt: number; map: Uint8Array }
/** `maps` starts with the measured picture and continues in steps of ten minutes. */
type RadarForecast = { picture: RadarPicture; maps: Uint8Array[] }

/** File names follow the clock, so the newest one is asked for directly instead of reading a list of 2,300 files. */
async function loadNewest(previous: RadarPicture | null): Promise<RadarPicture> {
  const newest = Math.floor(Date.now() / PICTURE_INTERVAL_MS) * PICTURE_INTERVAL_MS
  for (let observedAt = newest; observedAt >= newest - MAX_PICTURE_AGE_MS; observedAt -= PICTURE_INTERVAL_MS) {
    if (previous?.observedAt === observedAt) return previous
    const file = await radarImageFile(observationFile(observedAt))
    if (file) return { observedAt, map: readRadarMap(file) }
  }
  throw new Error('ČHMÚ has not published a radar picture for 20 minutes.')
}

export const radarPicture = createDataset({
  ttlMs: PICTURE_INTERVAL_MS + MINUTE_MS,
  renewsAt: ({ observedAt }) => nextPictureAt(observedAt),
  keepOnErrorMs: MAX_PICTURE_AGE_MS,
  load: loadNewest,
})

async function loadForecast(previous: RadarForecast | null): Promise<RadarForecast> {
  const picture = await radarPicture.current()
  if (previous?.picture === picture) return previous
  const maps = [picture.map]
  for (const lead of FORECAST_LEADS_MIN) {
    const file = await radarImageFile(forecastFile(picture.observedAt, lead))
    if (!file) throw new Error(`ČHMÚ has not published the radar forecast for minute ${lead}.`)
    maps.push(readRadarMap(file))
  }
  return { picture, maps }
}

export const radarForecast = createDataset({
  ttlMs: PICTURE_INTERVAL_MS + MINUTE_MS,
  renewsAt: ({ picture }) => nextPictureAt(picture.observedAt),
  keepOnErrorMs: MAX_PICTURE_AGE_MS,
  load: loadForecast,
})

function isYoung(picture: RadarPicture) {
  return Date.now() - picture.observedAt <= MAX_PICTURE_AGE_MS
}

/** Echo seen only above the ground, strong enough to be rain if it got there. */
function isAloftOver(picture: RadarPicture, point: Point) {
  const staysAloft = (level: number) => (level >= ALOFT + RAIN_LEVEL ? 1 : 0)
  return meanAround(picture.map, point, RAIN_RADIUS_KM, staysAloft) >= ALOFT_SHARE
}

/** The gauges around change the answer only for these, so nobody else waits for their files. */
function needsGauges({ raining, aloft }: { raining: boolean; aloft: boolean }) {
  return raining || aloft
}

function rainOn(picture: RadarPicture | null, point: Point) {
  if (!picture || !isYoung(picture)) return null
  if (!isMeasured(picture.map, point)) return null
  const reachesGround = (level: number) => (level >= RAIN_LEVEL && level < ALOFT ? 1 : 0)
  const share = meanAround(picture.map, point, RAIN_RADIUS_KM, reachesGround)
  return {
    observedAt: new Date(picture.observedAt).toISOString(),
    raining: share >= RAIN_SHARE,
    partly: share >= PARTLY_SHARE && share < RAIN_SHARE,
    aloft: share < PARTLY_SHARE && isAloftOver(picture, point),
  }
}

/**
 * Whether the newest ČHMÚ radar picture shows rain at the place. Null when the place is outside the picture or
 * there is no usable one, which is not the same as dry.
 */
export async function radarRainNow(lat: number, lon: number): Promise<RadarNow | null> {
  const point = mapPoint(lat, lon)
  const rain = isOnMap(point) ? rainOn(await withoutLongWait(radarPicture.current()), point) : null
  if (!rain) return null
  return { ...rain, wetAround: needsGauges(rain) && (await wetGaugeNear(lat, lon)) }
}

/** The same from the picture in memory. Nobody waits for a download here. */
export function radarRainNowAtHand(lat: number, lon: number) {
  const point = mapPoint(lat, lon)
  const rain = isOnMap(point) ? rainOn(radarPicture.atHand(), point) : null
  if (!rain) return null
  return { ...rain, wetAround: needsGauges(rain) && wetGaugeNearAtHand(lat, lon) }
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

function rainAheadIn(forecast: RadarForecast | null, point: Point) {
  if (!forecast || !isYoung(forecast.picture)) return null
  return isMeasured(forecast.picture.map, point) ? echoAhead(forecast, point) : null
}

/** Radar's half of the rain nowcast for a place; `rainNowcast` adds the hourly forecast. Null as in `radarRainNow`. */
export async function radarRainAhead(lat: number, lon: number): Promise<RadarRain | null> {
  const point = mapPoint(lat, lon)
  return isOnMap(point) ? rainAheadIn(await withoutLongWait(radarForecast.current()), point) : null
}

/** The same from the pictures in memory. Nobody waits for a download here. */
export function radarRainAheadAtHand(lat: number, lon: number) {
  const point = mapPoint(lat, lon)
  return isOnMap(point) ? rainAheadIn(radarForecast.atHand(), point) : null
}
