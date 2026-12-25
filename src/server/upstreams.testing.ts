import { palettePng } from './radarPicture.testing'

const HOUR = 3_600_000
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
  wetRadar?: boolean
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
      WIND_DIRECTION: hours.map(() => 270),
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
  return (element: string) =>
    Response.json({
      features: [...NEAR, ...FAR].map(([, id]) => ({ properties: { id, value: element === 'T' ? String(temperature).replace('.', ',') : '80', lastMeasurement } })),
    })
}

/** Stands in for `fetch`. Every source that is not listed answers 404. */
export function upstreams(world: World) {
  const full = {
    temperature: () => 5,
    chance: (hour: number) => (hour === world.rainHour ? 90 : 0),
    ...world,
  }
  const picture = world.wetRadar === undefined ? null : new Uint8Array(palettePng(() => (world.wetRadar ? 5 : 0)))
  return async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (/^(ensemble-)?api\.open-meteo\.com$/.test(url.hostname)) return Response.json(openMeteo(url, full))
    if (url.hostname === 'aladinonline.oblacno.cz') return Response.json(aladin(full))
    if (url.hostname === 'api.met.no') return Response.json(yr(full))
    if (url.hostname === 'data-provider.chmi.cz') return world.chmiMap?.(url.pathname.match(/10m\/(\w+)\//)![1]) ?? down()
    if (url.pathname.includes('/climate/now/metadata/meta1')) return chmiFile([...NEAR, ...FAR])
    if (url.pathname.includes('/climate/now/metadata/meta2')) return chmiFile([...NEAR, ...FAR].map(([wsi]) => ['10M', wsi, 'T']))
    if (url.pathname.includes('/climate/now/data/')) return world.chmiOpenData?.() ?? down()
    if (picture && url.pathname.includes('/maxz/')) return new Response(picture)
    return new Response('', { status: 404 })
  }
}
