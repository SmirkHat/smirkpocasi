import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import WeatherHero from './WeatherHero'

const PRAHA = { name: 'Praha', lat: 50.08, lon: 14.44 }
const PHOTO = { imageUrl: 'https://example.org/praha.jpg' }
const NOON = Date.parse('2026-06-21T11:00:00Z')
const MIDNIGHT = Date.parse('2026-06-21T23:00:00Z')

const hero = (image: typeof PHOTO | null | undefined, now = NOON) =>
  renderToStaticMarkup(<WeatherHero location={PRAHA} image={image} now={now} clear state="ready" />)

/** Opacity of the black layer behind the text, in the order of the gradient from top to bottom. */
const scrim = (markup: string) => [...markup.matchAll(/rgb\(0_0_0\/(0\.\d+)\)_(?:3\.5rem|calc)/g)].map(([, alpha]) => Number(alpha))

/** White text on a white photo that is covered by black of this opacity. */
function contrastOnWhite(alpha: number) {
  const channel = 1 - alpha
  const luminance = channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  return 1.05 / (luminance + 0.05)
}

describe('the hero over a photo', () => {
  it('is dark enough for white text on a white photo', () => {
    const [atName, atSmallText] = scrim(hero(PHOTO))
    expect(contrastOnWhite(atName)).toBeGreaterThan(3)
    expect(contrastOnWhite(atSmallText)).toBeGreaterThan(4.5)
  })

  it('dims the photo when the sun is down there', () => {
    expect(hero(PHOTO, NOON)).toContain('style="opacity:0"')
    expect(hero(PHOTO, MIDNIGHT)).toContain('style="opacity:0.55"')
  })
})

describe('the hero without a photo', () => {
  const HILLS = 'viewBox="0 0 400 130"'

  it('shows a landscape only once it is known that there is none', () => {
    expect(hero(null)).toContain(HILLS)
    expect(hero(PHOTO)).not.toContain(HILLS)
    expect(hero(undefined)).not.toContain(HILLS)
    // Nothing to darken yet, and black over the plain box would look broken.
    expect(scrim(hero(undefined))).toEqual([])
  })
})
