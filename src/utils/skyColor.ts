import { photoFilter, type HeroEffects } from './heroEffects'
import { heroGrade } from './heroGrade'
import { temperatureColor } from './temperatureColor'

/** The ground before the photo arrives, and the bar that slides over it. Plain, so that the photo keeps its real colours. */
const NIGHT = [19, 24, 33]
const DAY = [58, 70, 74]
const SURFACE_LIGHT = 0.5

const css = (rgb: number[]) => `rgb(${rgb.map(Math.round).join(' ')})`

/** The variables a page is coloured with. They are the only colours that follow the weather. */
export const SKY_COLOR_NAMES = ['--sky', '--sky-ink', '--sky-surface', '--primary', '--ring', '--photo-filter', '--photo-opacity', '--grade-lights', '--grade-shadows'] as const
export type SkyColors = Record<(typeof SKY_COLOR_NAMES)[number], string>

/** The top of the page follows the light of the sky, the accent the temperature on the scale of the hours and the week. */
export function skyColors(temperature: number, effects: HeroEffects): SkyColors {
  // Whole degrees, as shown: a tenth of a degree must not repaint the page.
  const accent = temperatureColor(Math.round(temperature))
  const sky = NIGHT.map((channel, index) => channel + (DAY[index] - channel) * effects.day)
  return {
    '--sky': css(sky),
    '--sky-ink': 'rgb(255 255 255)',
    '--sky-surface': css(sky.map((channel) => channel * SURFACE_LIGHT)),
    '--primary': accent,
    '--ring': accent,
    '--photo-filter': photoFilter(effects),
    '--photo-opacity': '1',
    ...heroGrade(effects),
  }
}

export const SKY_COLORS_KEY = 'smirkpocasi:sky'
