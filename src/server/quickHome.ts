import { reportsAtHand } from '../../handlers/aviation'
import { chmiReadings, chmiStations, stationsAtHand } from '../../handlers/chmi'
import { airQualityAtHand } from '../../handlers/chmi-aqi'
import { inCzechia } from '../../handlers/coordinates'
import { warningsAtHand } from '../../handlers/warnings'
import { normalizeAviation } from '../api/normalizers/aviation'
import { normalizeCHMI } from '../api/normalizers/chmi'
import { normalizeOpenMeteo } from '../api/normalizers/openmeteo'
import { PROVIDERS } from '../config/providers'
import { buildResult } from '../utils/consensusCore'
import { FORECAST_DAYS } from '../utils/forecastSeries'
import { sunriseAndSunset } from '../utils/sunElevation'
import { normalMaximaAt } from './climateNormals'
import { fallenRainAtHand } from './fallenRain'
import { mosmixArrival } from './mosmix'
import { mosmixAtHand } from './mosmixForecast'
import { mountainFilesAtHand, mountainReport } from './mountains'
import { elevationAtHand } from './placeElevation'
import { radarRainAheadAtHand, radarRainNowAtHand } from './radarRain'
import { writtenForecastAtHand } from './writtenForecast'

type Coordinates = { lat: number; lon: number }

const HALF_DAY_MS = 12 * 60 * 60 * 1000
const [CHMI, AVIATION] = ['chmi', 'aviation'].map((id) => PROVIDERS.find((provider) => provider.id === id)!)
/** Stands in for all the models. It never enters the full consensus, where nobody has measured its weight yet. */
const MOSMIX = {
  id: 'mosmix',
  name: 'DWD MOSMIX',
  type: 'Předpověď pro stanice',
  attribution: 'Data: Deutscher Wetterdienst (CC BY 4.0)',
  url: 'https://www.dwd.de/EN/ourservices/met_application_mosmix/met_application_mosmix.html',
  weight: 1,
}

/** On the clock of the place without an offset, which is how Open-Meteo writes them. */
function localTime(time: number, offsetSeconds: number) {
  return new Date(time + offsetSeconds * 1000).toISOString().slice(0, 16)
}

/** Sun times of the days shown, under the names of Open-Meteo. */
function sunDays({ hourly, utc_offset_seconds: offset }: NonNullable<ReturnType<typeof mosmixAtHand>>, { lat, lon }: Coordinates) {
  const days = [...new Set(hourly.time.map((time) => time.slice(0, 10)))].slice(0, FORECAST_DAYS)
  const suns = days.map((day) => sunriseAndSunset(Date.parse(`${day}T00:00Z`) + HALF_DAY_MS - offset * 1000, lat, lon))
  return {
    time: days,
    sunrise: suns.map(({ sunrise }) => localTime(sunrise, offset)),
    sunset: suns.map(({ sunset }) => localTime(sunset, offset)),
  }
}

function readingsAround({ lat, lon }: Coordinates) {
  const answer = stationsAtHand(lat, lon)
  return answer && 'nearby' in answer ? { ...normalizeCHMI(answer), fetchedAt: answer.fetchedAt } : answer
}

function airportNear({ lat, lon }: Coordinates) {
  const answer = reportsAtHand(lat, lon)
  return answer && { ...normalizeAviation(answer), fetchedAt: answer.fetchedAt }
}

const NOT_AT_HAND = { providerStatus: 'not-applicable', error: 'Zdroj není po ruce.' }

/**
 * The weather of a place from what the server holds in memory for the whole country, or null when that is not enough. It
 * waits for nothing, asks no service with a quota, and starts the downloads that are due for whoever comes next.
 */
export function weatherAtHand(place: Coordinates, now = Date.now()) {
  const { lat, lon } = place
  const isCzech = inCzechia(lat, lon)
  // On a server that has just started, the files for this come first. Reading all of them at once would take too long.
  const elevation = elevationAtHand(place)
  const forecast = elevation === null ? null : mosmixAtHand({ ...place, elevation }, now)
  if (!forecast) return null

  const readings = isCzech ? readingsAround(place) : NOT_AT_HAND
  const airport = isCzech ? airportNear(place) : null
  const daily = sunDays(forecast, place)
  const model = { ...normalizeOpenMeteo({ ...forecast, daily }, now), fetchedAt: forecast.fetchedAt }
  const answers = [readings, airport, model].map((value) => ({ status: 'fulfilled', value: value ?? NOT_AT_HAND }))
  const consensus = buildResult(answers, now, radarRainNowAtHand(lat, lon), [CHMI, AVIATION, MOSMIX])
  if (!Number.isFinite(consensus.consensus.temperature)) return null

  // The hours are in the consensus already. Here they would count as a second model.
  const { hourly, ...weather } = forecast
  return {
    weather: { ...weather, daily },
    // One forecast agrees with itself, which says nothing about how sure it is.
    consensus: { ...consensus, divergence: null, confidence: null },
    warnings: isCzech ? warningsAtHand(lat, lon) : null,
    airQuality: isCzech ? airQualityAtHand(lat, lon) : null,
    radarRain: radarRainAheadAtHand(lat, lon),
    fallenRain: isCzech ? fallenRainAtHand(lat, lon) : null,
    mountains: isCzech ? mountainReport(mountainFilesAtHand(now), { lat, lon, elevation }, consensus.consensus) : null,
    writtenForecast: writtenForecastAtHand(lat, lon),
    normalMaxima: normalMaximaAt(lat, lon, elevation),
    stationsMissing: !consensus.temperatureMeasurement && !(readings && 'providerStatus' in readings),
  }
}

/** Settles when everything that `weatherAtHand` cannot do without has arrived or failed. */
export async function weatherArrival(place: Coordinates) {
  await Promise.allSettled([chmiStations.current(), chmiReadings.current()])
  const elevation = elevationAtHand(place)
  if (elevation !== null) await mosmixArrival({ ...place, elevation })
}
