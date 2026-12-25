import { formatDateTime, formatHydroName } from './formatters'
import { DEFAULT_TIME_ZONE, dayKey } from './hourlyForecast'
import type { QuietLine } from './quietLines'
import type { RiverStation } from './riverStations'

type LevelPoint = { t: string; v: number }

/** ČHMÚ's official forecast as /api/hydro passes it on. Missing means unknown, never that no water is coming. */
export type RiverForecast = {
  issuedAt: string
  /** The highest level still ahead. */
  peak: LevelPoint
  points: LevelPoint[]
  /** The highest flood level the forecast reaches, null when it cannot be told. */
  floodLevel: number | null
}

/** What the home page gets: only a gauge that a forecast takes to a flood level, without the series. */
export type FloodForecast = Pick<RiverStation, 'name' | 'river' | 'distance' | 'height' | 'time' | 'floodLevel' | 'spa1' | 'spa2' | 'spa3'> & {
  forecast: Omit<RiverForecast, 'points'>
}

/*
 * Shares of the way from the drought limit to the first flood level. In 2026 such a rise was announced for 1 % of
 * gauges in quiet weeks and 13 % around thaws and rains, where two of three came at least half as high. Of the clear
 * rises that stay lower it was only every other one.
 */
const HALF_WAY_UP = 0.5
const CLEAR_RISE = 0.15

const ON_WEEKDAY = ['v neděli', 'v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu']

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** Every time here belongs to a Czech river, so a phone in London must not shift it. */
const pragueTime = (time: string | null | undefined) => formatDateTime(time, DEFAULT_TIME_ZONE)
const pragueDay = (time: string | number) => Date.parse(dayKey(new Date(time), DEFAULT_TIME_ZONE))

function dayWord(time: string, now: number) {
  const daysAhead = (pragueDay(time) - pragueDay(now)) / DAY_MS
  if (daysAhead === 0) return 'dnes'
  return daysAhead === 1 ? 'zítra' : ON_WEEKDAY[new Date(pragueDay(time)).getUTCDay()]
}

/** The top of a rise, or where a steady or falling river ends up. */
export function forecastSummary({ forecast, height }: RiverStation, now: number) {
  if (!forecast) return null
  const { peak, points } = forecast
  if (height != null && peak.v > height) return `nejvýš ${Math.round(peak.v)} cm ${dayWord(peak.t, now)}`
  const last = points.at(-1)!
  return `${dayWord(last.t, now)} ${Math.round(last.v)} cm`
}

/** The flood level ČHMÚ expects, only when it is higher than the one that already applies. */
export function expectedFloodLevel({ forecast, floodLevel }: Pick<RiverStation, 'floodLevel'> & { forecast?: Pick<RiverForecast, 'floodLevel'> | null }) {
  const expected = forecast?.floodLevel ?? 0
  return expected > (floodLevel ?? 0) ? expected : null
}

function isClearRise({ forecast, height, dry, spa1 }: RiverStation) {
  if (!forecast || height == null || spa1 == null) return false
  const bottom = dry ?? 0
  const range = spa1 - bottom
  return forecast.peak.v - bottom >= HALF_WAY_UP * range && forecast.peak.v - height >= CLEAR_RISE * range
}

/** "může": of 40 forecasts that reached the first level in 2026, only 19 came true. */
export function floodForecastText(station: RiverStation, now: number) {
  const level = expectedFloodLevel(station)
  if (!level) return null
  const { issuedAt, peak } = station.forecast!
  return `Podle předpovědi ČHMÚ z ${pragueTime(issuedAt)} může ${dayWord(peak.t, now)} dosáhnout ${level}.\u00a0povodňového stupně (${Math.round(peak.v)}\u00a0cm).`
}

/** What to say about a gauge in a list. Null when there is nothing worth a sentence, which does not mean that it is safe. */
export function forecastText(station: RiverStation, now: number) {
  if (expectedFloodLevel(station)) return floodForecastText(station, now)
  if (!isClearRise(station)) return null
  const { peak, floodLevel } = station.forecast!
  const next = (floodLevel ?? 0) + 1
  const limit = [station.spa1, station.spa2, station.spa3][next - 1]
  const rise = `ČHMÚ čeká ${dayWord(peak.t, now)} vzestup na\u00a0${Math.round(peak.v)}\u00a0cm`
  return limit == null ? `${rise}.` : `${rise}, ${next}.\u00a0stupeň je\u00a0${Math.round(limit)}\u00a0cm.`
}

/** For the top of the water page: the nearest such gauge, because every forecast has its own time of issue. */
export function forecastNotice(stations: RiverStation[], now: number) {
  const [nearest, ...others] = stations.filter(expectedFloodLevel)
  if (!nearest) return null
  const { issuedAt, peak } = nearest.forecast!
  const place = `${formatHydroName(nearest.name)}${nearest.distance == null ? '' : ` (${nearest.distance}\u00a0km)`}`
  const text = `Podle předpovědi ČHMÚ z ${pragueTime(issuedAt)} může ${place} ${dayWord(peak.t, now)} dosáhnout ${expectedFloodLevel(nearest)}.\u00a0povodňového stupně.`
  return others.length ? `${text} Dalších stanic: ${others.length}.` : text
}

/** An hour after the top, which bridges the time to the next load, and never on the next day: "v pátek" would mean the next one. */
export function isForecastOver({ peak }: Pick<RiverForecast, 'peak'>, now: number) {
  return Date.parse(peak.t) <= now - HOUR_MS || pragueDay(peak.t) < pragueDay(now)
}

/** The hint on the home page. It goes when the forecast is over, also in a copy that is shown without a connection. */
export function riverLine(gauge: FloodForecast | null | undefined, now: number): QuietLine | null {
  const level = gauge && expectedFloodLevel(gauge)
  if (!level || isForecastOver(gauge.forecast, now)) return null
  const { issuedAt, peak } = gauge.forecast
  const day = dayWord(peak.t, now)
  const issued = pragueTime(issuedAt)
  const issuedOn = issued.replace(/\s\S+$/u, '').replaceAll(' ', '\u00a0')
  const limit = [gauge.spa1, gauge.spa2, gauge.spa3][level - 1]
  const levelName = `${level}.\u00a0povodňový stupeň`
  return {
    kind: 'river',
    // Two lines of a phone, with who says it and on which day. The hour and the town of the gauge are in the detail.
    text: `ČHMÚ (${issuedOn}): ${formatHydroName(gauge.river || gauge.name)} ${day} možná ${levelName}.`,
    details: {
      rows: [
        { name: 'Naměřeno', note: `${formatHydroName(gauge.name)}, ${pragueTime(gauge.time)}`, value: `${Math.round(gauge.height!)} cm` },
        { name: 'Nejvýš v předpovědi', note: day, value: `${Math.round(peak.v)} cm` },
        ...(limit == null ? [] : [{ name: `${level}. povodňový stupeň`, value: `od ${Math.round(limit)} cm` }]),
      ],
      text: 'Předpověď není výstraha, tu vydává ČHMÚ zvlášť. Další stanice jsou na stránce Voda.',
      credit: { text: `Data: ČHMÚ, předpověď z ${issued}`, url: 'https://hydro.chmi.cz/hpps/' },
    },
  }
}
