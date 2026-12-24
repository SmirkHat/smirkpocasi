import { aqiMeasurements, aqiStations } from '../../handlers/chmi-aqi'
import { metarReports, tafReports } from '../../handlers/aviation'
import { chmiStations } from '../../handlers/chmi'
import { warningsFeed } from '../../handlers/warnings'

/**
 * Open government files that serve every place and take up to seconds to download. Refreshing them
 * on the container's health check costs no quota and spares the first visitor the wait.
 */
export function keepNationalDataFresh() {
  for (const dataset of [warningsFeed, aqiStations, aqiMeasurements, chmiStations, metarReports, tafReports]) {
    dataset.refreshAhead()
  }
}
