import { formatTime } from './formatters'

export type TemperatureMeasurement = { stations: number; nearestKm: number; newestAt: string }

function stationsRefine(count: number) {
  if (count === 1) return 'upřesňuje 1 stanice'
  return count < 5 ? `upřesňují ${count} stanice` : `upřesňuje ${count} stanic`
}

/** Every station we read stands in Central Europe, wherever the reader is. */
const STATION_TIME_ZONE = 'Europe/Prague'

/**
 * When and how near the temperature was measured. The time of the page alone would make old readings look new.
 * `null` means that nothing was measured nearby, `undefined` that we do not know, as in a bundle saved earlier.
 */
export function measuredNote(measurement?: TemperatureMeasurement | null) {
  if (measurement === undefined) return null
  if (!measurement) return 'Teplota je jen z předpovědních modelů, čerstvé měření z okolí chybí.'
  const { stations, nearestKm, newestAt } = measurement
  const distance = nearestKm < 1 ? 'do 1 km' : `${Math.round(nearestKm)} km`
  const nearest = stations === 1 ? `vzdálená ${distance}` : `nejbližší ${distance}`
  return `Teplotu ${stationsRefine(stations)} z okolí, ${nearest}, poslední měření ${formatTime(newestAt, STATION_TIME_ZONE)}.`
}
