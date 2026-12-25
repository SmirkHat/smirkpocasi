import { DEFAULT_TIME_ZONE, WET_HOUR_MM } from '../utils/hourlyForecast'
import { REQUESTED_FORECAST_DAYS } from '../utils/forecastSeries'
import { isWetWeatherCode, weatherCodeConsensus, weightedCircularMean } from '../utils/robustAggregate'
import { calculateRelativeHumidity, inferWeatherCode, pragueOffsetMs } from '../utils/weatherMath'
import { averageAt, hoursOf, startOfPragueDay, temperatureAt, wholeDaysAtHand, type Hour, type Place, type WeightedForecast } from './mosmix'

const DAY_MS = 24 * 60 * 60 * 1000

/** The direction of a station with hardly any wind is noise. */
function windDirectionAt(stations: WeightedForecast[], time: string) {
  return weightedCircularMean(
    stations.flatMap(({ forecast, weight }) => {
      const { windDirection, windSpeed } = forecast.hours.get(time) ?? {}
      return windDirection == null ? [] : [{ value: windDirection, weight: weight * Math.max(windSpeed ?? 1, 1) }]
    }),
  )
}

const RAIN_AS_SNOW: Record<number, number> = { 51: 71, 53: 71, 55: 73, 61: 71, 63: 73, 65: 75, 80: 85, 81: 85, 82: 86 }
const SNOW_AS_RAIN: Record<number, number> = { 71: 61, 73: 63, 75: 65, 77: 61, 85: 80, 86: 81 }
const SNOW_UP_TO = 1
const RAIN_FROM = 3

/** The stations may lie hundreds of metres lower than the place, where the same clouds bring rain instead of snow. */
function codeAtTemperature(code: number | null, temperature: number | null) {
  if (code === null || temperature === null) return code
  if (temperature <= SNOW_UP_TO) return RAIN_AS_SNOW[code] ?? code
  return temperature >= RAIN_FROM ? (SNOW_AS_RAIN[code] ?? code) : code
}

function wetCodeAt(stations: WeightedForecast[], time: string, temperature: number | null) {
  const votes = stations.flatMap(({ forecast, weight }) => {
    const code = forecast.hours.get(time)?.weatherCode
    return code != null && isWetWeatherCode(code) ? [{ value: code, weight }] : []
  })
  return codeAtTemperature(weatherCodeConsensus(votes), temperature)
}

type Averages = Record<'temperature' | 'precipitation' | 'cloudCover' | 'visibility', number | null>

/**
 * Stations vote only on what falls. The sky follows from the average cloud cover and visibility: a vote on it put a clear
 * sky against an overcast one of the full answer in 4.8 % of the dry hours, the averages in 1.6 %.
 */
function weatherCodeAt(stations: WeightedForecast[], time: string, { temperature, precipitation, cloudCover, visibility }: Averages) {
  const isWet = (precipitation ?? 0) >= WET_HOUR_MM
  const sky = { temperature, precipitation: isWet ? precipitation : 0, cloudCover, visibility, dewPoint: null, fogArea: null, humidity: null }
  return (isWet ? wetCodeAt(stations, time, temperature) : null) ?? inferWeatherCode(sky)
}

/** In the names of Open-Meteo, so that the page treats the stations like any other model. */
function openMeteoHour(stations: WeightedForecast[], time: string) {
  const average = (element: keyof Hour) => averageAt(stations, time, (hour) => hour[element])
  const temperature = temperatureAt(stations, time)
  const measuredDewPoint = average('dewPoint')
  // Moved to a summit, the air is colder than its dew point in the valley.
  const dewPoint = measuredDewPoint === null || temperature === null ? measuredDewPoint : Math.min(measuredDewPoint, temperature)
  const [precipitation, cloudCover, visibility] = [average('precipitation'), average('cloudCover'), average('visibility')]
  return {
    temperature_2m: temperature,
    dew_point_2m: dewPoint,
    relative_humidity_2m: calculateRelativeHumidity(temperature, dewPoint),
    precipitation,
    precipitation_probability: average('precipitationProbability'),
    weather_code: weatherCodeAt(stations, time, { temperature, precipitation, cloudCover, visibility }),
    wind_speed_10m: average('windSpeed'),
    wind_direction_10m: windDirectionAt(stations, time),
    wind_gusts_10m: average('windGust'),
    pressure_msl: average('pressure'),
    cloud_cover: cloudCover,
    visibility,
  }
}

/**
 * The forecast for a place from the files in memory, in the shape of an Open-Meteo answer, or null. It starts at midnight
 * in Prague. Nobody waits for a download here.
 */
export function mosmixAtHand(place: Place, now = Date.now()) {
  const midnight = startOfPragueDay(now)
  const from = new Date(midnight).toISOString()
  const until = new Date(midnight + REQUESTED_FORECAST_DAYS * DAY_MS).toISOString()
  const stations = wholeDaysAtHand(place, from)
  if (!stations.length) return null

  const offsetMs = pragueOffsetMs(now)
  const times = hoursOf(stations).filter((time) => time >= from && time <= until)
  const rows = times.map((time) => openMeteoHour(stations, time))
  const columns = Object.keys(rows[0]) as (keyof (typeof rows)[number])[]
  return {
    latitude: place.lat,
    longitude: place.lon,
    elevation: place.elevation,
    timezone: DEFAULT_TIME_ZONE,
    utc_offset_seconds: offsetMs / 1000,
    fetchedAt: stations.map(({ fetchedAt }) => fetchedAt).sort()[0],
    hourly: {
      time: times.map((time) => new Date(Date.parse(time) + offsetMs).toISOString().slice(0, 16)),
      ...Object.fromEntries(columns.map((column) => [column, rows.map((row) => row[column])])),
    } as Record<string, (number | null)[]> & { time: string[] },
  }
}
