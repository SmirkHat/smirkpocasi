import type { SeenSky } from './heroSky'

type Sky = { cover: number; fog?: number; rain?: number; snow?: number; storm?: number }

/** All from 0 to 1. Even an overcast sky leaves gaps, or the place under it would disappear. */
const SKIES = new Map<number, Sky>([
  [1, { cover: 0.18 }], [2, { cover: 0.34 }], [3, { cover: 0.72 }],
  [45, { cover: 0.2, fog: 0.8 }], [48, { cover: 0.2, fog: 0.9 }],
  [51, { cover: 0.55, rain: 0.15 }], [53, { cover: 0.58, rain: 0.25 }], [55, { cover: 0.62, rain: 0.35 }],
  [56, { cover: 0.55, rain: 0.15 }], [57, { cover: 0.6, rain: 0.3 }],
  [61, { cover: 0.58, rain: 0.35 }], [63, { cover: 0.64, rain: 0.6 }], [65, { cover: 0.72, rain: 1 }],
  [66, { cover: 0.58, rain: 0.35 }], [67, { cover: 0.64, rain: 0.6 }],
  [71, { cover: 0.5, snow: 0.35 }], [73, { cover: 0.58, snow: 0.6 }], [75, { cover: 0.66, snow: 1 }], [77, { cover: 0.5, snow: 0.3 }],
  [80, { cover: 0.45, rain: 0.35 }], [81, { cover: 0.52, rain: 0.6 }], [82, { cover: 0.62, rain: 1 }],
  [85, { cover: 0.45, snow: 0.4 }], [86, { cover: 0.55, snow: 0.8 }],
  [95, { cover: 0.7, rain: 0.8, storm: 1 }], [96, { cover: 0.72, rain: 0.9, storm: 1 }], [99, { cover: 0.76, rain: 1, storm: 1 }],
])

/** In km/h, where small branches begin to move. */
const WINDY = 20
const STRONGEST = 70
/** Most weather comes to Central Europe from the west. */
const USUAL_DIRECTION = 270

/** It is not dark at once: the light comes and goes around sunrise and sunset, in minutes. */
const TWILIGHT = 35
const MORNING = 50

export type HeroEffects = {
  cover: number
  fog: number
  rain: number
  snow: number
  storm: number
  /** Whether what falls is snow, 0 or 1. The radar tells where, this tells what. */
  frozen: number
  gusts: number
  /** Km/h towards the right and the bottom of the photo, which has north at the top. */
  windX: number
  windY: number
  /** 0 at night, 1 in full daylight. */
  day: number
  /** Direct sunlight, which clouds and fog take away. */
  sun: number
  /** Where the sun stands from the middle of the photo: east in the morning, south at noon. */
  sunX: number
  sunY: number
  /** How low and golden the sun is. */
  golden: number
  /** From -1 in hard frost over 0 on a mild day to 1 in the heat. */
  warmth: number
  /** The glare of a hot day. */
  heat: number
}

/** In degrees Celsius. */
const HOT_FROM = 20
const HOTTEST = 38
const MILD = 12
const FROSTY = -10

const between = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high)
/** Steps too small to see must not repaint the page every minute. */
const rounded = (value: number) => Math.round(value * 50) / 50

function daylight({ minutes, sunrise, sunset }: { minutes?: number | null; sunrise?: number | null; sunset?: number | null }) {
  if (minutes == null || sunrise == null || sunset == null) return { day: 1, way: 0.5 }
  // Where the sun sets after midnight, the first hours of the day still belong to the evening before.
  const moment = minutes < sunset - 24 * 60 ? minutes + 24 * 60 : minutes
  const sinceEdge = Math.min(moment - sunrise, sunset - moment)
  return {
    day: between((sinceEdge + TWILIGHT) / (TWILIGHT + MORNING), 0, 1),
    way: between((moment - sunrise) / (sunset - sunrise), 0, 1),
  }
}

const FREEZING = 1

/** The radar goes before the weather code, the satellite has half the say about clouds, and only the code knows fog. */
function skyOf(code: number | null | undefined, temperature: number | null | undefined, cloudCover: number | null | undefined, seen: SeenSky | null | undefined) {
  const expected = { cover: 0, fog: 0, rain: 0, snow: 0, storm: 0, ...SKIES.get(code ?? -1) }
  const frozen = expected.snow > 0 || (!expected.rain && temperature != null && temperature <= FREEZING)
  const reported = cloudCover == null ? expected.cover : (expected.cover + cloudCover / 100) / 2
  const falling = seen?.falling ?? Math.max(expected.rain, expected.snow)
  return {
    fog: expected.fog,
    // The satellite's picture is up to half an hour old, and by then the wind has moved it. The report is from now.
    cover: seen?.cover == null ? reported : (seen.cover + reported) / 2,
    rain: frozen ? 0 : falling,
    snow: frozen ? falling : 0,
    storm: seen?.flashes == null ? expected.storm : Number(seen.flashes),
    frozen: Number(frozen),
  }
}

/** What the sky over the aerial photo looks like from above. The times are minutes of the day at the place. */
export function heroEffects({ code, temperature, cloudCover, seen, windSpeed, windDirection, ...times }: {
  code?: number | null
  temperature?: number | null
  /** Per cent of the sky, for places that no satellite watches. */
  cloudCover?: number | null
  seen?: SeenSky | null
  windSpeed?: number | null
  /** Degrees the wind blows from. */
  windDirection?: number | null
  minutes?: number | null
  sunrise?: number | null
  sunset?: number | null
}): HeroEffects {
  const sky = skyOf(code, temperature, cloudCover, seen)
  const wind = between(windSpeed ?? 0, 0, STRONGEST)
  const from = ((windDirection ?? USUAL_DIRECTION) * Math.PI) / 180
  const { day, way } = daylight(times)
  const height = Math.sin(way * Math.PI)
  const sun = day * between(1 - sky.cover * 1.35, 0, 1) * (1 - sky.fog)
  return {
    ...sky,
    gusts: wind < WINDY ? 0 : 0.3 + (0.7 * (wind - WINDY)) / (STRONGEST - WINDY),
    windX: -Math.sin(from) * wind,
    windY: Math.cos(from) * wind,
    day: rounded(day),
    sun: rounded(sun),
    sunX: rounded(Math.cos(way * Math.PI)),
    sunY: rounded(height),
    golden: rounded((1 - height) ** 2),
    warmth: rounded(temperature == null ? 0 : between((temperature - MILD) / (temperature < MILD ? MILD - FROSTY : HOTTEST - MILD), -1, 1)),
    heat: rounded(sun * between(((temperature ?? 0) - HOT_FROM) / (HOTTEST - HOT_FROM), 0, 1)),
  }
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share

/** The photo itself in this light: bright and vivid in the sun, dull under clouds, dark at night, soft in fog and rain. */
export function photoFilter({ cover, fog, rain, snow, day, heat, warmth }: HeroEffects) {
  const gloom = between(cover * 0.75 + fog * 0.5 + rain * 0.25, 0, 1)
  // The ceiling keeps white text readable over pale roofs.
  const brightness = mix(0.4, mix(0.7, 0.5, gloom), day) + heat * 0.08
  const saturation = mix(0.4, mix(1.55, 0.75, gloom), day) + heat * 0.35
  const contrast = mix(0.95, 0.8, Math.max(fog, gloom * 0.6)) - heat * 0.1
  const softness = fog * 2.4 + Math.max(rain, snow) * 0.9
  // Greens lean to yellow in the heat and to blue in the cold.
  const hue = warmth > 0 ? warmth * -5 : warmth * -14
  return `contrast(${contrast.toFixed(2)}) brightness(${brightness.toFixed(2)}) saturate(${saturation.toFixed(2)}) hue-rotate(${Math.round(hue * day)}deg)${softness ? ` blur(${softness.toFixed(1)}px)` : ''}`
}
