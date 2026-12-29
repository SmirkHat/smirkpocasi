import { aqiMeasurements, aqiStations } from '../../handlers/chmi-aqi'
import { metarReports, tafReports } from '../../handlers/aviation'
import { chmiReadings, chmiStations } from '../../handlers/chmi'
import { chmiRadarFrames } from '../../handlers/chmi-radar'
import { warningsFeed } from '../../handlers/warnings'
import { lastHoursOfRain } from './fallenRain'
import { keepMosmixFresh } from './mosmix'
import { keepMountainsFresh } from './mountains'
import { radarForecast, radarPicture } from './radarRain'
import { hourlyRainSums } from './rainGauges'
import { writtenForecasts } from './writtenForecast'

/**
 * Open data that serves every place and takes up to seconds to download. Refreshing it
 * on the container's health check costs no quota and spares the first visitor the wait.
 */
export function keepNationalDataFresh() {
  const datasets = [
    warningsFeed,
    aqiStations,
    aqiMeasurements,
    chmiStations,
    chmiReadings,
    metarReports,
    tafReports,
    radarPicture,
    radarForecast,
    chmiRadarFrames,
    lastHoursOfRain,
    hourlyRainSums,
    writtenForecasts,
  ]
  for (const dataset of datasets) dataset.refreshAhead()
  keepMountainsFresh()
  keepMosmixFresh()
}
