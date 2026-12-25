import { hourOfDay } from './formatters'
import { dayKey, type ForecastDay, type HourlyPoint } from './hourlyForecast'
import { isWetHour } from './rainOutlook'

const SATURDAY = 6
/** From Thursday on. The rule was checked on forecasts up to three days old. */
const MAX_DAYS_TO_SATURDAY = 2
/** Later on Saturday there is nothing left to choose. */
const LAST_HOUR_TO_CHOOSE = 10
const DAYTIME = { from: 8, to: 20 }
/**
 * Millimetres while people are out. Over a year at 15 stations the recommended day got less than 1 mm in 95 % of cases,
 * had more sun than the other one in 87 %, and was the wetter one in 4 %.
 */
const DRY_BELOW_MM = 0.5
const WET_FROM_MM = 2
/** The row of a day that is called dry must not say that rain is about as likely as not. */
const DRY_BELOW_PROBABILITY = 40
/** At and below it snow may fall, which was not checked, and which some people wait for. */
const RAIN_ABOVE_CELSIUS = 2
/**
 * km/h of average wind in any daytime hour. Gusts are about twice that and the forecast has none: of the recommended
 * days this silences, 88 % had gusts of 50 km/h or more.
 */
const WINDY_FROM_KMH = 25
const HOUR_MS = 60 * 60 * 1000

type Validity = { onset?: string | null; expires?: string | null }
type Names = { better: string; other: string }
const NAMES: Record<'today' | 'tomorrow' | 'saturday' | 'sunday', Names> = {
  today: { better: 'dnešek', other: 'dnes' },
  tomorrow: { better: 'zítřek', other: 'zítra' },
  saturday: { better: 'sobota', other: 'v sobotu' },
  sunday: { better: 'neděle', other: 'v neděli' },
}

function weekday(day: ForecastDay) {
  return new Date(day.key).getUTCDay()
}

function daytimeWeather(day: ForecastDay, timeZone: string) {
  const hours = day.hours.filter((hour) => {
    const localHour = hourOfDay(hour.time, timeZone)
    return localHour >= DAYTIME.from && localHour < DAYTIME.to
  })
  const wet = hours.filter(isWetHour)
  const wettest = wet.reduce<HourlyPoint | null>((best, hour) => (best && best.precipMm! >= hour.precipMm! ? best : hour), null)
  return {
    known: hours.length > 0 && hours.every((hour) => hour.precipMm != null),
    mm: hours.reduce((sum, hour) => sum + (hour.precipMm ?? 0), 0),
    probability: Math.max(...hours.map((hour) => hour.precipProb ?? 0)),
    wettest,
    wind: Math.max(...hours.map((hour) => hour.windSpeed ?? 0)),
  }
}

type DaytimeWeather = ReturnType<typeof daytimeWeather>

function isFine({ mm, probability, wettest, wind }: DaytimeWeather) {
  return mm < DRY_BELOW_MM && probability < DRY_BELOW_PROBABILITY && !wettest && wind < WINDY_FROM_KMH
}

/** Also a warning whose start or end nobody knows: this must not recommend a day ČHMÚ warns of. */
function isWarnedOf(day: ForecastDay, warnings: Validity[]) {
  const starts = day.hours[0].time.getTime()
  const ends = day.hours.at(-1)!.time.getTime() + HOUR_MS
  return warnings.some(({ onset, expires }) => !(Date.parse(onset ?? '') >= ends) && !(Date.parse(expires ?? '') <= starts))
}

function isRainy({ mm, wettest }: DaytimeWeather) {
  return mm >= WET_FROM_MM && (wettest?.temperature ?? 0) > RAIN_ABOVE_CELSIUS
}

function sentence(fine: Names, rainy: Names) {
  return `Na ven je lepší ${fine.better}, ${rainy.other} má pršet.`
}

/** "Na ven je lepší sobota, v neděli má pršet." Null unless one of the two days is wet, the other fine, and it is time to plan. */
export function weekendChoice({ days, now, timeZone, warnings = [] }: {
  /** From today on. */
  days: ForecastDay[]
  now: number
  timeZone: string
  warnings?: Validity[]
}) {
  const index = days.findIndex((day) => weekday(day) === SATURDAY)
  const [saturday, sunday] = days.slice(index)
  if (index < 0 || index > MAX_DAYS_TO_SATURDAY || !sunday) return null
  const isSaturday = saturday.key === dayKey(new Date(now), timeZone)
  if (isSaturday && hourOfDay(new Date(now), timeZone) >= LAST_HOUR_TO_CHOOSE) return null

  const [first, second] = [daytimeWeather(saturday, timeZone), daytimeWeather(sunday, timeZone)]
  if (!first.known || !second.known) return null
  const names = isSaturday ? [NAMES.today, NAMES.tomorrow] : [NAMES.saturday, NAMES.sunday]
  if (isFine(first) && isRainy(second) && !isWarnedOf(saturday, warnings)) return sentence(names[0], names[1])
  if (isFine(second) && isRainy(first) && !isWarnedOf(sunday, warnings)) return sentence(names[1], names[0])
  return null
}
