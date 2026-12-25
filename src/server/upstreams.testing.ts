import { mosmixFile, runOf } from './mosmix.testing'
import { palettePng, tar } from './radarPicture.testing'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** Midnight in Praha at the start of Friday 25 December 2026. Hours below are counted from it. */
export const MIDNIGHT = Date.parse('2026-12-24T23:00:00Z')
export const PRAHA = { lat: '50.075', lon: '14.438' }
export const hourAt = (hour: number) => new Date(MIDNIGHT + hour * HOUR)

const RAIN_MM = 2
const pragueStamp = (hour: number) => hourAt(hour + 1).toISOString().slice(0, 16)
const down = () => new Response('', { status: 502 })

type Answer = Response | Promise<Response>

/** The weather every source agrees on, and how ČHMÚ's own services behave. */
export type World = {
  now: number
  /** The only hour with rain. */
  rainHour?: number
  /** Chance of rain in % that every model gives an hour. */
  chance?: (hour: number) => number
  temperature?: (hour: number) => number
  /** The documented station files. */
  chmiOpenData?: () => Answer
  /** The files behind ČHMÚ's station map, for temperature (T) and humidity (H). */
  chmiMap?: (element: string) => Answer
  /** One radar picture, wet or dry everywhere, without ČHMÚ's forecast. */
  wetRadar?: boolean
  /** Radar picture and forecast with an hour of rain that reaches Praha in so many minutes; negative when it came before. */
  rainArrivesIn?: number
  /** DWD's station forecasts, with these values instead of a quiet day. */
  mosmix?: Parameters<typeof mosmixFile>[1]
}

/** Rain, its chance and its code are stamped with the end of their hour. */
function openMeteo(url: URL, { now, rainHour, temperature, chance }: Required<Pick<World, 'now' | 'temperature' | 'chance'>> & World) {
  const hours = Array.from({ length: Number(url.searchParams.get('forecast_days')) * 24 }, (_, hour) => hour)
  const during = (field: string, hour: number) => {
    const raining = hour === rainHour
    if (field === 'precipitation') return raining ? RAIN_MM : 0
    if (field === 'precipitation_probability') return chance(hour)
    if (field === 'weather_code' || field === 'weathercode') return raining ? 61 : 3
    return null
  }
  const at = (field: string, hour: number) => {
    if (field === 'temperature_2m') return temperature(hour)
    return field === 'pressure_msl' ? 1015 : 5
  }
  const hourNow = (now - MIDNIGHT) / HOUR
  const fields = (name: string) => url.searchParams.get(name)?.split(',') ?? []
  const column = (read: (field: string) => unknown, name: string) => Object.fromEntries(fields(name).map((field) => [field, read(field)]))
  const days = hours.filter((hour) => hour % 24 === 0)
  return {
    timezone: 'Europe/Prague',
    utc_offset_seconds: 3600,
    elevation: 200,
    ...(url.searchParams.has('current') && {
      current: {
        time: pragueStamp(Math.floor(hourNow * 4) / 4),
        interval: 900,
        ...column((field) => during(field, Math.floor(hourNow)) ?? at(field, hourNow), 'current'),
      },
    }),
    hourly: { time: hours.map(pragueStamp), ...column((field) => hours.map((stamp) => during(field, stamp - 1) ?? at(field, stamp)), 'hourly') },
    daily: { time: days.map((hour) => pragueStamp(hour).slice(0, 10)), ...column(() => days.map(() => null), 'daily') },
  }
}

/** Rain comes two hours late, everything else on time. */
function aladin({ rainHour, temperature }: Required<Pick<World, 'temperature'>> & World) {
  const hours = Array.from({ length: 54 }, (_, hour) => hour)
  return {
    forecastTimeIso: '2026-12-25 00:00:00',
    forecastLength: hours.length,
    weatherIconNames: [],
    parameterValues: {
      TEMPERATURE: hours.map(temperature),
      WIND_SPEED: hours.map(() => 2),
      // The mirror says where the wind blows to, all others where it comes from.
      WIND_DIRECTION: hours.map(() => 90),
      PRECIPITATION_TOTAL: [...hours, hours.length].map((hour) => (hour - 2 === rainHour ? RAIN_MM : 0)),
    },
  }
}

/** Rain is stamped with the start of its hour. */
function yr({ now, rainHour, temperature }: Required<Pick<World, 'temperature'>> & World) {
  const first = Math.floor((now - MIDNIGHT) / HOUR)
  const timeseries = Array.from({ length: 48 }, (_, index) => first + index).map((hour) => ({
    time: hourAt(hour).toISOString(),
    data: {
      instant: { details: { air_temperature: temperature(hour), wind_speed: 2, wind_from_direction: 270 } },
      next_1_hours: {
        summary: { symbol_code: hour === rainHour ? 'rain' : 'cloudy' },
        details: { precipitation_amount: hour === rainHour ? RAIN_MM : 0 },
      },
    },
  }))
  return { properties: { timeseries } }
}

/** Six thermometers going north from Praha, 2.2 km apart, and a hundred far away, without which the map would look broken. */
const NEAR = Array.from({ length: 6 }, (_, index) => [`wsi${index}`, `S${index}`, `Stanice ${index}`, 14.438, 50.08 + index * 0.02, 200])
const FAR = Array.from({ length: 100 }, (_, index) => [`far${index}`, `X${index}`, `Daleko ${index}`, 18.5, 49.5, 300])
const chmiFile = (values: unknown[][]) => Response.json({ data: { data: { values } } })
const measuredAt = (now: number, minutesAgo: number) => `${new Date(now - minutesAgo * 60_000).toISOString().slice(0, 15)}0:00Z`

export function chmiOpenData(now: number, minutesAgo: number, temperature: number) {
  const time = measuredAt(now, minutesAgo)
  return chmiFile([['x', 'T', time, temperature], ['x', 'H', time, 80]])
}

export function chmiMap(now: number, minutesAgo: number, temperature: number) {
  const lastMeasurement = measuredAt(now, minutesAgo)
  // One temperature for the whole country is a broken file, so the far stations differ.
  const values = [...NEAR.map(() => temperature), ...FAR.map((_, index) => temperature - (index % 10))]
  return (element: string) =>
    Response.json({
      features: [...NEAR, ...FAR].map(([, id], index) => ({
        properties: { id, value: element === 'T' ? String(values[index]).replace('.', ',') : '80', lastMeasurement },
      })),
    })
}

/** Praha's pixel in the whole picture. One pixel is a kilometre, and the rain moves east by one a minute. */
const PRAHA_PIXEL = { col: 226, row: 239 }
const PICTURE_MS = 5 * MINUTE

function movingRain(arrivesIn: number, minutes: number) {
  const front = PRAHA_PIXEL.col - arrivesIn + minutes
  return palettePng((col, row) => (col <= front && col > front - 60 && Math.abs(row - PRAHA_PIXEL.row) < 70 ? 5 + ((col - minutes) % 3 + 3) % 3 : 0))
}

function radarFiles(now: number, arrivesIn: number) {
  const observedAt = Math.floor(now / PICTURE_MS) * PICTURE_MS
  const stamp = (time: number) => new Date(time).toISOString().replace(/\D/g, '').replace(/^(\d{8})(\d{4}).*/, '$1.$2')
  const forecast = [10, 20, 30, 40, 50, 60].map((lead) => [
    `${stamp(observedAt)}/pacz2gmaps3.fct_z_max.${stamp(observedAt + lead * MINUTE)}.${lead}.png`,
    movingRain(arrivesIn, lead),
  ])
  return { stamp: stamp(observedAt), picture: movingRain(arrivesIn, 0), forecast: tar(Object.fromEntries(forecast)) }
}

/** The rest of a complete answer: no warning, clean air. */
function quietDay(url: URL) {
  if (url.hostname === 'vystrahy-cr.chmi.cz') {
    return new Response('<alert><info><language>cs</language><event>Žádná výstraha</event></info></alert>')
  }
  if (url.hostname === 'air-quality-api.open-meteo.com') return Response.json({ current: { european_aqi: 20, pm10: 9, pm2_5: 7 } })
  if (url.pathname.endsWith('/metadata/metadata.json')) {
    const measurement = { IdRegistration: 1, ComponentCode: 'PM10' }
    const station = { LocalityCode: 'A', Name: 'Praha', Localization: { LatAsNumber: 50.08, LonAsNumber: 14.44 }, MeasuringPrograms: [{ Measurements: [measurement] }] }
    return Response.json({ data: { Localities: [station] } })
  }
  if (url.pathname.endsWith('/airquality_1h_avg_CZ.csv')) return new Response('id,start,type,value\n1,2026-12-25T09:00:00Z,8,9\n')
  return null
}

/** Stands in for `fetch`. Every source that is not listed answers 404. */
export function upstreams(world: World) {
  const full = {
    temperature: () => 5,
    chance: (hour: number) => (hour === world.rainHour ? 90 : 0),
    ...world,
  }
  const picture = world.wetRadar === undefined ? null : new Uint8Array(palettePng(() => (world.wetRadar ? 5 : 0)))
  const radar = world.rainArrivesIn === undefined ? null : radarFiles(world.now, world.rainArrivesIn)
  return async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const quiet = quietDay(url)
    if (quiet) return quiet
    if (/^(ensemble-)?api\.open-meteo\.com$/.test(url.hostname)) return Response.json(openMeteo(url, full))
    if (url.hostname === 'aladinonline.oblacno.cz') return Response.json(aladin(full))
    // Without ČHMÚ's own point forecast Aladin comes from the mirror above.
    if (url.pathname.endsWith('/graf.meteogram')) return down()
    if (url.hostname === 'api.met.no') return Response.json(yr(full))
    if (url.hostname === 'data-provider.chmi.cz') return world.chmiMap?.(url.pathname.match(/10m\/(\w+)\//)![1]) ?? down()
    if (url.pathname.includes('/climate/now/metadata/meta1')) return chmiFile([...NEAR, ...FAR])
    if (url.pathname.includes('/climate/now/metadata/meta2')) return chmiFile([...NEAR, ...FAR].map(([wsi]) => ['10M', wsi, 'T']))
    if (url.pathname.includes('/climate/now/data/')) return world.chmiOpenData?.() ?? down()
    if (world.mosmix && url.hostname === 'opendata.dwd.de') return new Response(new Uint8Array(mosmixFile(runOf(url.pathname, Date.now()), world.mosmix)))
    if (picture && url.pathname.includes('/maxz/')) return new Response(picture)
    if (radar && url.pathname.includes(`z_max3d.${radar.stamp}.`)) return new Response(new Uint8Array(radar.picture))
    if (radar && url.pathname.includes(`fct_z_max.${radar.stamp}.`)) return new Response(new Uint8Array(radar.forecast))
    return new Response('', { status: 404 })
  }
}
