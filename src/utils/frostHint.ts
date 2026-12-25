import { hourOfDay } from './formatters'
import { dayKey, type ForecastDay, type HourlyPoint } from './hourlyForecast'
import type { QuietLine } from './quietLines'

/** Hours before 9:00 belong to the night, because the coldest one comes around sunrise. */
const NIGHT = { from: 18, to: 9 }
/**
 * The American weather service issues its frost advisory for mostly clear and calm nights with a minimum of 36 °F
 * (2.2 °C) or less: under such a sky the ground is colder than the air at two metres.
 */
const COLD_SKY = { maxWeatherCode: 2, clearShare: 0.5, windBelow: 12 }

/**
 * Against ČHMÚ's ground thermometers our forecast allows a little more than those 2.2 °C: there was frost at the ground
 * in 86 % of the nights this picks, and it picks 57 % of all with one. Since July 2026 ČHMÚ no longer warns of it.
 */
const GROUND_FROST = { atMost: 3, atMostUnderColdSky: 4 }
const LAST_HOUR_TO_COVER_PLANTS = 5
/** Month and day. Earlier in April nearly every night is that cold and little is outside. */
const GROWING_SEASON = { from: '04-15', to: '10-31' }

/** Observers at ten stations noted hoarfrost after 82 % of such nights. They noted it after others as well: this finds half. */
const HOARFROST_AT_MOST = 1
const HOUR_TO_PLAN_THE_MORNING = 15
const OFFICIAL_ICE = /námraz|náled|ledovk|kluzk/iu

/** The night that is coming, or the one that is ending while it is still morning. */
function nightHours([today, tomorrow]: ForecastDay[], localHour: number, timeZone: string) {
  const isEarly = ({ time }: HourlyPoint) => hourOfDay(time, timeZone) < NIGHT.to
  if (localHour < NIGHT.to) return today?.hours.filter(isEarly) ?? []
  const evening = today?.hours.filter(({ time }) => hourOfDay(time, timeZone) >= NIGHT.from) ?? []
  return [...evening, ...(tomorrow?.hours.filter(isEarly) ?? [])]
}

function hasColdSky(night: HourlyPoint[]) {
  const clear = night.filter(({ weatherCode }) => weatherCode != null && weatherCode <= COLD_SKY.maxWeatherCode)
  const wind = night.reduce((sum, { windSpeed }) => sum + (windSpeed ?? COLD_SKY.windBelow), 0) / night.length
  return clear.length >= night.length * COLD_SKY.clearShare && wind < COLD_SKY.windBelow
}

/**
 * Frost that costs plants or a few minutes with a scraper. It says nothing about roads and pavements: rain followed by
 * frost, the rule one would use, missed nearly all days on which observers saw ice, and people would trust the
 * silence. Ice is for ČHMÚ's warnings, and where one speaks of it this stays quiet.
 */
export function frostHint({ days, now, timeZone, latitude, warnings = [] }: {
  /** From today on. */
  days: ForecastDay[]
  now: number
  timeZone: string
  latitude: number
  warnings?: Array<{ event?: string; headline?: string }>
}): QuietLine | null {
  const localHour = hourOfDay(new Date(now), timeZone)
  const night = nightHours(days, localHour, timeZone)
  const temperatures = night.flatMap(({ temperature }) => temperature ?? [])
  if (!temperatures.length) return null

  const lowest = Math.min(...temperatures)
  const coldSky = hasColdSky(night)
  const isMorning = localHour >= LAST_HOUR_TO_COVER_PLANTS && localHour < NIGHT.to
  const today = dayKey(new Date(now), timeZone).slice(5)
  if (latitude > 0 && today >= GROWING_SEASON.from && today <= GROWING_SEASON.to) {
    if (isMorning || lowest > (coldSky ? GROUND_FROST.atMostUnderColdSky : GROUND_FROST.atMost)) return null
    return { kind: 'plants', text: `V noci bude ${lowest < 0 ? '' : 'při zemi nejspíš '}mrznout. Citlivým rostlinám pomůže zakrytí.` }
  }

  const isMidday = localHour >= NIGHT.to && localHour < HOUR_TO_PLAN_THE_MORNING
  const officialIce = warnings.some(({ event, headline }) => OFFICIAL_ICE.test(`${event} ${headline}`))
  if (isMidday || officialIce || !coldSky || lowest > HOARFROST_AT_MOST) return null
  return { kind: 'windscreen', text: `${isMorning ? 'Venku je' : 'Ráno bude'} nejspíš jinovatka. Na oškrábání auta se hodí pár minut navíc.` }
}
