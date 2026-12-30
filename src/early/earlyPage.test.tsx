import fs from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { pageHead, pageSourceHash } from '../../pageHeadPlugin'
import { firstAnswerUrl, homeUrl } from '../lib/homeRequests'
import { MIDNIGHT } from '../server/upstreams.testing'
import { HOME_CACHE_KEY, withClientMeta } from '../utils/homeBundles'
import { SKY_COLOR_NAMES } from '../utils/skyColor'
import { earlyPage } from './earlyPage'
import { earlyState } from './earlyState'

const NOW = MIDNIGHT + 10.4 * 3_600_000
const PRAHA = { name: 'Praha', lat: 50.0755, lon: 14.4378, source: 'search' }

function bundle(hoursOld = 0) {
  const at = NOW - hoursOld * 3_600_000
  const times = Array.from({ length: 24 * 8 }, (_, hour) => new Date(MIDNIGHT + hour * 3_600_000))
  const value = <T,>(of: (hour: number) => T) => times.map((_, hour) => of(hour))
  const days = Array.from({ length: 8 }, (_, day) => ({
    key: new Date(MIDNIGHT + (day * 24 + 6) * 3_600_000).toISOString().slice(0, 10),
    time: MIDNIGHT + day * 86_400_000,
    tempMin: -4 + day,
    tempMax: 3 + day,
    tempMaxError: day,
    precipSum: day,
    weatherCode: [3, 61, 71, 0, 95, 45, 2, 3][day],
    hours: 24,
  }))
  return withClientMeta(
    {
      weather: { timezone: 'Europe/Prague', current: {}, daily: { sunrise: ['2026-12-25T08:01'], sunset: ['2026-12-25T16:05'] } },
      consensus: { consensus: { temperature: -1.4, apparentTemperature: -6, weatherCode: 71 }, currentRain: { state: 'raining', observedMm60: 1 } },
      forecast: {
        days,
        hours: {
          time: times.map((time) => time.getTime()),
          temperature: value((hour) => -3 + (hour % 24) / 3),
          precipMm: value((hour) => (hour % 7 === 3 ? 1.4 : 0)),
          precipProb: value((hour) => (hour * 13) % 100),
          windSpeed: value(() => 12),
          windDirection: value(() => 200),
          weatherCode: value((hour) => [0, 3, 61, 71, 95][hour % 5]),
        },
      },
      warnings: [
        { id: 'a', event: 'Silné "sněžení" & <vítr>', severity: 'Severe', areas: ['Praha'], onset: new Date(NOW - 3_600_000).toISOString(), expires: new Date(NOW + 7_200_000).toISOString() },
        { id: 'b', event: 'Náledí', severity: 'Extreme', areas: ['Praha'] },
      ],
      warningsAttribution: 'ČHMÚ',
      mountains: { avalanche: { region: 'Krkonoše', url: 'https://www.horskasluzba.cz/?a=1&b=2', level: 3, publishedAt: '2026-12-25T07:30:00+01:00', validUntil: '2026-12-26T07:30:00+01:00', text: 'Text' } },
      normalMaxima: Array(12).fill(15),
      requestLat: PRAHA.lat,
      requestLon: PRAHA.lon,
      updatedAt: new Date(at).toISOString(),
    },
    undefined,
    at,
  )
}

type Known = { place?: object | null; full?: object; first?: object; stored?: object }

/** The script exactly as the server writes it into the page. */
let script = ''
beforeAll(async () => {
  const load = pageHead().load as (this: unknown, id: string) => Promise<string>
  script = JSON.parse((await load.call({ environment: { name: 'ssr' } }, '\0virtual:early-page')).slice('export default '.length))
})

function answerAt(url: string, body: object | undefined) {
  return body && { url, at: NOW, response: Promise.resolve(new Response()), answer: { body, headers: new Headers({ Date: new Date(NOW).toUTCString() }), receivedAt: NOW } }
}

/** Runs the script in a page that knows this much, and returns what it wrote and what React writes from the same. */
function draw({ place = PRAHA, full, first, stored }: Known) {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  const root = { innerHTML: '', addEventListener: () => undefined, isConnected: true, contains: () => false }
  const colors: Record<string, string> = {}
  const window: any = {
    __earlyPlace: place,
    __prefetch: { home: answerAt(homeUrl(PRAHA), full), first: answerAt(firstAnswerUrl(PRAHA), first) },
  }
  vi.stubGlobal('window', window)
  vi.stubGlobal('localStorage', { getItem: (key: string) => (key === HOME_CACHE_KEY && stored ? JSON.stringify(stored) : null) })
  vi.stubGlobal('document', { getElementById: () => root, documentElement: { style: { setProperty: (name: string, value: string) => (colors[name] = value) } } })
  new Function(script)()
  const state = earlyState()
  return { html: root.innerHTML, colors, stage: state.stage, expected: renderToStaticMarkup(earlyPage(state, NOW).page) }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** Two spellings of the same HTML: how characters are escaped, how an empty attribute and a void element are written. */
const normalized = (html: string) =>
  html
    .replaceAll('&quot;', '&#34;')
    .replaceAll('&amp;', '&#38;')
    .replaceAll('&lt;', '&#60;')
    .replaceAll('&gt;', '&#62;')
    .replaceAll('&#x27;', "'")
    .replaceAll('/>', '>')
    .replace(/ (id|aria-controls)="[^"]*"/g, '')
    // One tag on a line makes a difference readable. The order of attributes means nothing.
    .split(/(?=<)/)
    .map((tag) => tag.replace(/^(<\w+)((?: [\w-]+="[^"]*")+)/, (_, name, attributes) => name + attributes.match(/ [\w-]+="[^"]*"/g).sort().join('')))

describe('the page drawn before React', () => {
  it.each<[string, Known]>([
    ['blank', { place: null }],
    ['blank', {}],
    ['first', { first: bundle() }],
    ['ready', { full: bundle(), first: bundle() }],
    ['ready', { stored: bundle() }],
    ['older', { stored: bundle(3) }],
  ])('is what React would write, %s', (stage, known) => {
    const drawn = draw(known)
    expect(drawn.stage).toBe(stage)
    expect(normalized(drawn.html)).toEqual(normalized(drawn.expected))
    expect(Object.keys(drawn.colors)).toHaveLength(stage === 'blank' ? 0 : SKY_COLOR_NAMES.length)
  })

  it('shows a single location status until a place is available', () => {
    const { html } = draw({ place: null })
    expect(html).toContain('Zjišťuji polohu')
    expect(html).not.toContain('Načítám předpověď')
    expect(html).not.toContain('Hodina předpovědi')
  })

  it('keeps the place picker available without offering an empty forecast', () => {
    const html = draw({}).html.replaceAll('\u00a0', ' ')
    for (const known of ['Praha', 'Načítám předpověď', 'Změnit místo', 'aria-busy="true"']) expect(html).toContain(known)
    expect(html).not.toMatch(/NaN|undefined|Neznámé počasí|type="range"|aria-expanded|Zítra|11:00/)
  })
})

it('gives pages kept for offline use a new version when only the styles or this script change', () => {
  expect(pageSourceHash()).toMatch(/^[0-9a-f]{64}$/)
  expect(pageSourceHash()).toBe(pageSourceHash())
  const read = fs.readFileSync
  for (const file of ['styles.css', 'early/earlyState.ts']) {
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation(((path: string, ...rest: []) => (String(path).endsWith(`/src/${file}`) ? 'changed' : read(path, ...rest))) as typeof read)
    const changed = pageSourceHash()
    spy.mockRestore()
    expect(changed, file).not.toBe(pageSourceHash())
  }
})
