import { temperatureColor, temperatureChannels } from './temperatureColor'

type Rgb = readonly number[]

const WHITE = 255
/** Taking away most of the weakest channel keeps the hue strong in the dark, where plain dimming ends in grey. */
const NIGHT_GREY_SHARE = 0.55
const NIGHT_LIGHT = 0.5
const NIGHT_INK_LIGHT = 0.45

const css = (rgb: Rgb) => `rgb(${rgb.map(Math.round).join(' ')})`

/** The variables a page is coloured with. They are the only colours that follow the weather. */
export const SKY_COLOR_NAMES = ['--sky', '--sky-ink', '--primary', '--ring'] as const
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
  return { '--sky': css(sky), '--sky-ink': css(ink), '--primary': accent, '--ring': accent }
}

export const SKY_COLORS_KEY = 'smirkpocasi:sky'
