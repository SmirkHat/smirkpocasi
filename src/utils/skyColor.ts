import { temperatureColor, temperatureChannels } from './temperatureColor'

type Rgb = readonly number[]

const WHITE = 255
/** Taking away most of the weakest channel keeps the hue strong in the dark, where plain dimming ends in grey. */
const NIGHT_GREY_SHARE = 0.55
const NIGHT_LIGHT = 0.5
const NIGHT_INK_LIGHT = 0.45

/** Pushes the aerial photo away from the lightness of the ink, so that text stays readable on snow as well as on a forest. */
const PHOTO = {
  night: { '--photo-filter': 'contrast(0.8) brightness(0.4)', '--photo-opacity': '0.6' },
  day: { '--photo-filter': 'contrast(0.55) brightness(1.75)', '--photo-opacity': '0.4' },
}

const css = (rgb: Rgb) => `rgb(${rgb.map(Math.round).join(' ')})`

/** The variables a page is coloured with. They are the only colours that follow the weather. */
export const SKY_COLOR_NAMES = ['--sky', '--sky-ink', '--sky-surface', '--primary', '--ring', '--photo-filter', '--photo-opacity'] as const
export type SkyColors = Record<(typeof SKY_COLOR_NAMES)[number], string>

/**
 * One flat colour for the whole top of the page: its hue is the temperature, bright by day and dark by night. The same
 * scale colours the hours and the week, so the colour can be read and is no decoration.
 */
export function skyColors(temperature: number, isNight: boolean): SkyColors {
  // Whole degrees, as shown: a tenth of a degree must not repaint the page.
  const degrees = Math.round(temperature)
  const light = temperatureChannels(degrees)
  const accent = temperatureColor(degrees)
  const weakest = Math.min(...light)
  const sky = isNight ? light.map((channel) => (channel - weakest * NIGHT_GREY_SHARE) * NIGHT_LIGHT) : light
  const ink = isNight ? light.map((channel) => channel + (WHITE - channel) * NIGHT_INK_LIGHT) : [17, 17, 17]
  const surface = sky.map((channel) => isNight ? 12 + channel * 0.48 : WHITE - (WHITE - channel) * 0.2)
  return { '--sky': css(sky), '--sky-ink': css(ink), '--sky-surface': css(surface), '--primary': accent, '--ring': accent, ...(isNight ? PHOTO.night : PHOTO.day) }
}

export const SKY_COLORS_KEY = 'smirkpocasi:sky'
