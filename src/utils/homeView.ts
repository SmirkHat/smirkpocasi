import { avalancheLine } from './avalancheLine'
import { exceptionalMaximum } from './againstNormal'
import { blankDays } from './blankDays'
import { decodeForecast, mergeBundleForecast } from './compactHome'
import { temperatureRange } from './dayOutlook'
import { applyFallenRain } from './fallenRain'
import { firstDailyValue } from './forecast'
import { heroEffects } from './heroEffects'
import { hourOfDay } from './formatters'
import { frostHint } from './frostHint'
import type { SeenSky } from './heroSky'
import type { HomeFields } from './homeFields'
import { DEFAULT_TIME_ZONE, daysFromToday, type ForecastDay } from './hourlyForecast'
import { inversionLine } from './inversionLine'
import { applyNowcast } from './nowcastDays'
import { momentOf, temperatureAt, withTemperatureAt } from './olderForecast'
import { pickQuietLines, quotesDanger } from './quietLines'
import { rainNowcast } from './rainNowcast'
import { currentWeatherCode, currentWeatherLabel, rainOutlook, upcomingHours } from './rainOutlook'
import { riverLine } from './riverForecast'
import { skyColors } from './skyColor'
import { snowLine } from './snowLine'
import { temperatureChange } from './temperatureChange'
import { getWeatherInfo, isCalmWeather, isNightHour } from './weatherCodes'
import { sunTimes, toLocalDayMinutes } from './weatherMath'
import { weekendChoice } from './weekendChoice'

/** What a bundle that is no longer current still says about this moment: its forecast. */
function olderForecast(home: HomeFields, days: ForecastDay[], now: number) {
  if (!home.updatedAt) return null
  const moment = momentOf(home, now)
  const temperature = temperatureAt(days.flatMap((day) => day.hours), moment)
  return temperature === null ? null : { temperature, days: withTemperatureAt(days, moment, temperature) }
}

/**
 * Everything the top of the page says, worked out from one answer. No React in here: the script that draws the page
 * before the app has loaded reads its numbers from the same place, so the two can never differ.
 *
 * `isOutdated` is an answer from hours ago. Its forecast does describe this moment, what was measured or calculated for
 * a moment back then does not.
 */
export function homeView(home: HomeFields, { latitude, now, isOutdated, seen }: { latitude: number; now: number; isOutdated: boolean; seen?: SeenSky | null }) {
  const { weather, consensus } = home
  const values = consensus?.consensus
  const current = weather?.current
  const timeZone: string = weather?.timezone || DEFAULT_TIME_ZONE
  const { days: allDays, sourceNames } = home.forecast
    ? { days: decodeForecast(home.forecast), sourceNames: undefined }
    : mergeBundleForecast({ weather, consensus })
  const older = isOutdated ? olderForecast(home, allDays, now) : null
  const modelDays = daysFromToday(older?.days ?? allDays, timeZone, now)
  const currentRain = isOutdated ? null : consensus?.currentRain

  const nowcast = rainNowcast(home.radarRain, modelDays.flatMap((day) => day.hours), now)
  const { days: expectedDays, steps } = applyNowcast(modelDays, nowcast, now)
  const days = applyFallenRain(expectedDays, home.fallenRain)
  const isBlank = !days.length
  const shownDays = isBlank && weather ? blankDays(now, timeZone) : days
  const hours = shownDays.flatMap((day) => day.hours)
  // The arrows in the hero belong to the 24 hours drawn right under them, not to a day that may be almost over.
  const range = temperatureRange(days, upcomingHours(hours, now))
  const outlook = isBlank ? null : rainOutlook({ steps, currentRain, now, timeZone })

  const warnings = home.warnings.filter((warning) => !(Date.parse(warning.expires) <= now))
  const warningInForce = warnings.some((warning) => !(Date.parse(warning.onset) > now))
  const quietLines = pickQuietLines([
    riverLine(home.river, now),
    avalancheLine(home.mountains?.avalanche, now),
    inversionLine(home.mountains?.sun, now, home.warnings),
    snowLine(home.mountains?.snow, now),
    exceptionalMaximum({ days, normalMaxima: home.normalMaxima, now, timeZone }),
    frostHint({ days, now, timeZone, latitude, warnings: home.warnings }),
  ])

  // The consensus keeps Prague time, the weather block the time of the place.
  const { sunrise, sunset } = sunTimes(
    firstDailyValue(weather?.daily, 'sunrise') ?? values?.sunrise,
    firstDailyValue(weather?.daily, 'sunset') ?? values?.sunset,
  )
  const temperature: number | null = older ? older.temperature : isOutdated ? null : (values?.temperature ?? current?.temperature_2m ?? null)
  const apparentTemperature = older ? null : (values?.apparentTemperature ?? current?.apparent_temperature)
  const thisHour = older ? upcomingHours(hours, now)[0] : null
  const weatherCode = currentWeatherCode({
    code: older ? thisHour?.weatherCode : (values?.weatherCode ?? current?.weathercode),
    temperature,
    rainState: currentRain?.state,
    outlook,
  })
  const effects = heroEffects({
    code: weatherCode,
    temperature,
    cloudCover: older ? null : (values?.cloudCover ?? current?.cloud_cover),
    seen,
    windSpeed: older ? thisHour?.windSpeed : (values?.windSpeed ?? current?.windspeed_10m),
    windDirection: older ? thisHour?.windDirection : (values?.windDirection ?? current?.winddirection_10m),
    minutes: toLocalDayMinutes(now, timeZone),
    sunrise,
    sunset,
  })
  const hour = hourOfDay(new Date(now), timeZone)
  const isNight = isNightHour(hour, sunrise, sunset)
  const { label, Icon } = getWeatherInfo(weatherCode, { night: isNight })

  return {
    isBlank: temperature === null,
    timeZone,
    days: shownDays,
    hours,
    sourceNames,
    nowcast,
    outlook,
    warnings,
    quietLines,
    notes: [
      temperatureChange({ days, yesterday: weather?.yesterday, now, timeZone }),
      weekendChoice({ days, now, timeZone, warnings: home.warnings }),
    ],
    currentRain,
    sunrise,
    sunset,
    /** Nothing but night is left of today. */
    isEvening: isNight && hour >= 12,
    temperature,
    effects,
    feelsLike: temperature === null || apparentTemperature == null || Math.round(apparentTemperature) === Math.round(temperature) ? null : apparentTemperature,
    tempMax: range.max ?? firstDailyValue(weather?.daily, 'temperature_2m_max'),
    tempMin: range.min ?? firstDailyValue(weather?.daily, 'temperature_2m_min'),
    label: currentWeatherLabel(label, weatherCode, outlook),
    // No smirk without knowing that no warning is in force.
    isCalm: !warningInForce && !home.warningsMissing && !quotesDanger(quietLines) && isCalmWeather(weatherCode),
    Icon,
    colors: temperature === null ? null : skyColors(temperature, effects),
  }
}

export type HomeView = ReturnType<typeof homeView>
