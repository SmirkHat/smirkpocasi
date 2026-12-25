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

function daytimeRain(day: ForecastDay, timeZone: string) {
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
  }
}

type DaytimeRain = ReturnType<typeof daytimeRain>

function isDry({ mm, probability, wettest }: DaytimeRain) {
  return mm < DRY_BELOW_MM && probability < DRY_BELOW_PROBABILITY && !wettest
}

function isRainy({ mm, wettest }: DaytimeRain) {
  return mm >= WET_FROM_MM && (wettest?.temperature ?? 0) > RAIN_ABOVE_CELSIUS
}

function sentence(dry: Names, rainy: Names) {
  return `Na ven je lepší ${dry.better}, ${rainy.other} má pršet.`
}

/** "Na ven je lepší sobota, v neděli má pršet." Null unless exactly one of the two days is wet and it is time to plan. */
export function weekendChoice({ days, now, timeZone }: {
  /** From today on. */
  days: ForecastDay[]
  now: number
  timeZone: string
}) {
  const index = days.findIndex((day) => weekday(day) === SATURDAY)
  const [saturday, sunday] = days.slice(index)
  if (index < 0 || index > MAX_DAYS_TO_SATURDAY || !sunday) return null
  const isSaturday = saturday.key === dayKey(new Date(now), timeZone)
  if (isSaturday && hourOfDay(new Date(now), timeZone) >= LAST_HOUR_TO_CHOOSE) return null

  const [first, second] = [daytimeRain(saturday, timeZone), daytimeRain(sunday, timeZone)]
  if (!first.known || !second.known) return null
  const names = isSaturday ? [NAMES.today, NAMES.tomorrow] : [NAMES.saturday, NAMES.sunday]
  if (isDry(first) && isRainy(second)) return sentence(names[0], names[1])
  if (isDry(second) && isRainy(first)) return sentence(names[1], names[0])
  return null
}
