import { soilAt } from '../src/server/soil'
import { upperAir } from '../src/server/upperAir'
import { foreignAvalanche } from '../src/server/foreignAvalanche'
import { temperatureSpread } from '../src/server/temperatureSpread'
import { imgwNowcast } from '../src/server/imgwNowcast'
import { roadWeatherAt } from '../src/server/roadWeather'
import { imsSnowAt } from '../src/server/imsSnow'
import { withoutLongWait } from '../src/server/dataset'

/** One request on opening the detailed observations. It never waits on or populates the forecast cache. */
export async function weatherDetails(lat: number, lon: number) {
  const [soil, profiles, avalanche, spread, rain, road, snowCover] = await Promise.all([
    soilAt(lat, lon).catch(() => null),
    upperAir(lat, lon).catch(() => null),
    foreignAvalanche(lat, lon).catch(() => null),
    withoutLongWait(temperatureSpread({ lat, lon }), 4800),
    // The public observations licence does not clearly cover this separate fusion product.
    process.env.IMGW_NOWCAST_ENABLED === '1' ? imgwNowcast({ lat, lon }).catch(() => null) : null,
    roadWeatherAt(lat, lon).catch(() => null),
    imsSnowAt(lat, lon).catch(() => null),
  ])
  return { soil, profiles, avalanche, spread: spread ?? [], rain, road, snowCover }
}

export type WeatherDetails = Awaited<ReturnType<typeof weatherDetails>>
