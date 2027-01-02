import type { HeroEffects } from './heroEffects'

type Rgb = [number, number, number]
/** What white turns into, and what black turns into. */
type Tone = { lights: Rgb; shadows: Rgb }

const NEUTRAL: Tone = { lights: [255, 255, 255], shadows: [0, 0, 0] }
const FROST: Tone = { lights: [206, 230, 255], shadows: [2, 16, 42] }
const HEAT: Tone = { lights: [255, 243, 214], shadows: [22, 10, 4] }
const RAIN: Tone = { lights: [200, 224, 230], shadows: [4, 24, 32] }
const SNOW: Tone = { lights: [222, 234, 255], shadows: [20, 28, 46] }
const FOG: Tone = { lights: [232, 236, 238], shadows: [36, 40, 44] }
const STORM: Tone = { lights: [196, 214, 190], shadows: [8, 22, 26] }
const LOW_SUN: Tone = { lights: [255, 212, 140], shadows: [46, 20, 22] }
const TWILIGHT: Tone = { lights: [214, 192, 255], shadows: [26, 14, 54] }
const NIGHT: Tone = { lights: [190, 208, 255], shadows: [3, 7, 20] }

const mixed = (from: Rgb, to: Rgb, share: number) => from.map((channel, index) => channel + (to[index] - channel) * share) as Rgb
const css = (rgb: Rgb) => `rgb(${rgb.map(Math.round).join(' ')})`

/**
 * The look of a film for this weather: frost is blue, heat amber, rain teal and a storm greenish, a low sun turns lights
 * to gold and shadows to violet. Later layers cover the earlier ones, as the light of the hour does with everything.
 */
export function heroGrade({ warmth, rain, snow, fog, storm, sun, golden, day }: HeroEffects) {
  const layers: [Tone, number][] = [
    [FROST, Math.max(-warmth, 0) * 0.9],
    [HEAT, Math.max(warmth, 0) * (0.35 + 0.65 * sun)],
    [RAIN, Math.min(rain * 1.4, 0.85)],
    [SNOW, Math.min(snow * 1.2, 0.7)],
    [FOG, fog * 0.8],
    [STORM, storm * 0.75],
    [LOW_SUN, golden * Math.min(sun * 1.6, 1)],
    // Only once the sun is down, which is at two fifths of the daylight.
    [TWILIGHT, Math.max(1 - Math.abs(day - 0.25) / 0.3, 0) * 0.75],
    [NIGHT, (1 - day) ** 2],
  ]
  const { lights, shadows } = layers.reduce(
    (tone, [next, share]) => ({ lights: mixed(tone.lights, next.lights, share), shadows: mixed(tone.shadows, next.shadows, share) }),
    NEUTRAL,
  )
  return { '--grade-lights': css(lights), '--grade-shadows': css(shadows) }
}
