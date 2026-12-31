import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { homeFields } from '../utils/homeFields'
import { homeView } from '../utils/homeView'
import WeatherHero from './WeatherHero'
import { icons } from './WeatherIcons'

const known = { label: 'Jasno', isCalm: true, Icon: icons.clear, temperature: -4.6, feelsLike: -9, tempMax: 1, tempMin: -7 }
const hero = (props: Partial<Parameters<typeof WeatherHero>[0]> = {}) => renderToStaticMarkup(<WeatherHero placeName="Praha" weather={known} {...props} />)

describe('the hero', () => {
  it('says the weather in the same words to eyes and to ears', () => {
    const page = hero()
    expect(page).toContain('Teď </span>−5°')
    expect(page).toContain('pocitově −9°')
  })

  it('keeps the smirk until a warning starts and brings it back when it ends', () => {
    const onset = '2027-01-01T18:00:00+01:00'
    const expires = '2027-01-02T15:00:00+01:00'
    const home = homeFields({
      weather: { current: { temperature_2m: 6, weathercode: 3 } },
      warnings: [{ onset, expires }],
    })
    const at = (now: number) => hero({ weather: homeView(home, { now, latitude: 49.4, isOutdated: false }) })
    expect(at(Date.parse(onset) - 1)).toContain('href="/logo.svg#smirk"')
    expect(at(Date.parse(onset))).toContain('href="/logo.svg#smirk-eyes"')
    expect(at(Date.parse(expires))).toContain('href="/logo.svg#smirk"')
  })

  it('stands complete before a number is known, and says what it waits for', () => {
    const page = hero({ isWaiting: true, waitingText: 'Načítá se předpověď…', weather: { ...known, temperature: null, tempMax: null, tempMin: null, feelsLike: null } })
    expect(page).toContain('Načítá se předpověď…')
    expect(page).toContain('aria-busy="true"')
    for (const absent of ['Jasno', '—', '°', 'pocitově']) expect(page).not.toContain(absent)
  })

  it('offers a new attempt when there is nothing to show', () => {
    const page = hero({ failure: { message: 'Server není dostupný', onRetry: async () => undefined } })
    expect(page).toContain('role="alert"')
    expect(page).toContain('Zkusit znovu')
    expect(page).not.toContain('Jasno')
  })
})

it('offers a refresh with the time of the displayed data', () => {
  expect(hero({ update: { time: '8:24', failed: false } })).toContain('aria-label="Obnovit počasí. Data z 8:24"')
  expect(hero({ update: { time: '8:24', failed: true } })).toContain('Zkusit znovu')
  expect(hero({ isWaiting: true })).not.toContain('data-refresh')
})
