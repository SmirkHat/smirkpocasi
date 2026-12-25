import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCATION_KEY } from '@/store/weatherStore'
import { formatDegrees, formatPlaceName } from '@/utils/formatters'
import { HOME_CACHE_KEY, INSTANT_MAX_AGE_MS, bundleAge, locationKey, pickBundle, withClientMeta } from '@/utils/homeBundles'
import { networkEstimate } from '@/utils/locationPolicy'
import { EARLY_HERO, PLACE_THEME_KEY } from './earlyHero'
import { earlyHomeAnswer, headPrefetchScript, homeUrl } from './headPrefetch'

const MINUTE = 60 * 1000
const PRAHA = { name: 'Praha', lat: 50.0755, lon: 14.4378 }
const FAR_AWAY = { name: 'Brno', lat: 49.195, lon: 16.607 }

function answerFor(temperature: number | null, place = PRAHA, more = {}) {
  return {
    consensus: { consensus: { temperature } },
    requestLat: Number(place.lat.toFixed(3)),
    requestLon: Number(place.lon.toFixed(3)),
    updatedAt: new Date().toISOString(),
    ...more,
  }
}

function receivedAgo(bundle: object, ms: number) {
  const now = Date.now()
  return { ...withClientMeta({ ...bundle, updatedAt: new Date(now - ms).toISOString() }, new Headers({ Date: new Date(now - ms).toUTCString() }), now - ms) }
}

type Visit = {
  place?: object | null
  stored?: unknown
  answer?: object | 'never' | 'broken' | number
  geo?: object
  theme?: string
  /** The slots are parsed only after the script has started. */
  slotsLater?: boolean
}

/** Runs the real head script and returns what stands in the slots of the skeleton. */
async function open({ place = PRAHA, stored, answer = 'never', geo, theme, slotsLater = false }: Visit) {
  const storage: Record<string, string> = {
    ...(place && { [LOCATION_KEY]: JSON.stringify(place) }),
    ...(stored !== undefined && { [HOME_CACHE_KEY]: typeof stored === 'string' ? stored : JSON.stringify(stored) }),
    ...(theme && { [PLACE_THEME_KEY]: theme }),
  }
  const colors: Record<string, string> = {}
  const slots = Object.fromEntries(Object.values(EARLY_HERO).map((id) => [id, { textContent: '' }]))
  let parsed = !slotsLater
  const page = {
    documentElement: { style: { setProperty: (name: string, value: string) => (colors[name] = value) } },
    getElementById: (id: string) => (parsed ? (slots[id] ?? null) : null),
    get readyState() {
      return parsed ? 'interactive' : 'loading'
    },
  }
  vi.stubGlobal('window', {})
  new Function('window', 'document', 'location', 'localStorage', 'navigator', 'requestAnimationFrame', 'fetch', headPrefetchScript())(
    window,
    page,
    { pathname: '/' },
    { getItem: (key: string) => storage[key] ?? null },
    {},
    (callback: () => void) => setTimeout(callback, 1),
    async (url: string) => {
      if (url.startsWith('/api/geo')) return Response.json(geo ?? {})
      if (!url.startsWith('/api/home') || answer === 'never') return new Promise(() => {})
      if (answer === 'broken') throw new TypeError('Failed to fetch')
      return typeof answer === 'number' ? Response.json({ error: 'x' }, { status: answer }) : Response.json(answer)
    },
  )
  if (slotsLater) await new Promise((resolve) => setTimeout(resolve, 5))
  parsed = true
  await new Promise((resolve) => setTimeout(resolve, 10))
  return { place: slots[EARLY_HERO.place].textContent, temperature: slots[EARLY_HERO.temperature].textContent, note: slots[EARLY_HERO.note].textContent, colors }
}

afterEach(() => vi.unstubAllGlobals())

describe('the place and temperature written before React starts', () => {
  it('writes both the way the page does', async () => {
    for (const temperature of [6.23, -0.4, -0.5, -12.5, 0, 21.5]) {
      expect((await open({ answer: answerFor(temperature) })).temperature).toBe(formatDegrees(temperature))
    }
    for (const name of ['Praha', 'Lípa (okres Zlín)', 'Nová Ves (u Chotěboře) (okres Havlíčkův Brod)', ' Ústí (nad) Labem ']) {
      expect((await open({ place: { ...PRAHA, name } })).place).toBe(formatPlaceName(name))
    }
  })

  it('falls back to the same value as the page when there is no consensus temperature', async () => {
    const answer = answerFor(null, PRAHA, { weather: { current: { temperature_2m: 3.4 } } })
    expect((await open({ answer })).temperature).toBe('3°')
    expect((await open({ answer: answerFor(null) })).temperature).toBe('')
  })

  it('waits for the skeleton when the script is faster than the HTML', async () => {
    expect(await open({ answer: answerFor(6), slotsLater: true })).toMatchObject({ place: 'Praha', temperature: '6°' })
  })

  it('leaves an old answer from an outage to the page, which can say how old it is', async () => {
    const ago = (ms: number) => ({ stale: true, updatedAt: new Date(Date.now() - ms).toISOString() })
    expect((await open({ answer: answerFor(6, PRAHA, ago(4 * MINUTE)) })).temperature).toBe('6°')
    expect((await open({ answer: answerFor(6, PRAHA, ago(6 * MINUTE)) })).temperature).toBe('')
  })

  it('shows the place alone while the answer is on its way, and when it fails', async () => {
    for (const answer of ['never', 'broken', 502] as const) {
      expect(await open({ answer })).toEqual({ place: 'Praha', temperature: '', note: '', colors: {} })
    }
  })

  it('names an estimated place like the page does, and says that it is only approximate', async () => {
    const visit = await open({ place: null, geo: { ...PRAHA, accuracy: 'ip' }, answer: answerFor(6) })
    expect(visit).toMatchObject({ place: networkEstimate(PRAHA, 'Prague', 'ip').name, temperature: '6°', note: 'Přibližná poloha' })
    expect(await open({ place: null, geo: { ...PRAHA, accuracy: 'country' } })).toMatchObject({ place: '', temperature: '', note: '' })
  })
})

describe('stored weather before React starts', () => {
  const shows = async (stored: unknown, place: typeof PRAHA = PRAHA) => (await open({ place, stored })).temperature

  it('never shows what the page itself would not show as current', async () => {
    const day = 24 * 60 * MINUTE
    for (const age of [0, MINUTE, 4 * MINUTE, 5 * MINUTE + 1000, 40 * MINUTE, 5 * 60 * MINUTE, day, -10 * MINUTE]) {
      const bundle = receivedAgo(answerFor(6), age)
      const allowed = pickBundle([bundle], PRAHA, INSTANT_MAX_AGE_MS) !== null
      expect(allowed, `${age} ms`).toBe(bundleAge(bundle) < INSTANT_MAX_AGE_MS)
      expect(await shows(bundle), `${age} ms`).toBe(allowed ? '6°' : '')
    }
  })

  it('counts the age the answer had when it arrived', async () => {
    const headers = new Headers({ Date: new Date().toUTCString() })
    const old = withClientMeta({ ...answerFor(6), updatedAt: new Date(Date.now() - 6 * MINUTE).toISOString() }, headers)
    expect(await shows(old)).toBe('')
  })

  it('belongs to exactly this place', async () => {
    expect(await shows(receivedAgo(answerFor(6), MINUTE), FAR_AWAY)).toBe('')
    expect(await shows(receivedAgo(answerFor(6), MINUTE))).toBe('6°')
  })

  it('ignores what older versions or a broken storage left behind', async () => {
    const { clientMeta: _, ...withoutMeta } = receivedAgo(answerFor(6), MINUTE)
    for (const stored of [withoutMeta, '{broken', 'null', '[]', '"text"', { requestLat: PRAHA.lat }]) expect(await shows(stored)).toBe('')
  })

  it('gives way to the fresh answer', async () => {
    const visit = await open({ stored: receivedAgo(answerFor(6), MINUTE), answer: answerFor(9) })
    expect(visit.temperature).toBe('9°')
  })
})

describe('colours of the place', () => {
  const theme = JSON.stringify({ place: locationKey(PRAHA), colors: { '--primary': '#c96f5f' } })

  it('are set for the place they were taken from, and survive a broken entry', async () => {
    expect((await open({ theme })).colors).toEqual({ '--primary': '#c96f5f' })
    expect((await open({ theme, place: FAR_AWAY })).colors).toEqual({})
    expect(await open({ theme: '{broken', answer: answerFor(6) })).toMatchObject({ temperature: '6°', colors: {} })
  })
})

describe('the answer handed to the page', () => {
  it('is what the script has shown, for the same address only', async () => {
    const answer = answerFor(6)
    await open({ answer })
    expect(earlyHomeAnswer(homeUrl(PRAHA))?.body).toEqual(answer)
    expect(earlyHomeAnswer(homeUrl(PRAHA, true))).toBeNull()
    expect(earlyHomeAnswer(homeUrl(FAR_AWAY))).toBeNull()
  })

  it('is missing until it has arrived, after a failure and after a minute', async () => {
    for (const answer of ['never', 'broken', 502] as const) {
      await open({ answer })
      expect(earlyHomeAnswer(homeUrl(PRAHA))).toBeNull()
    }
    await open({ answer: answerFor(6) })
    window.__prefetch!.home!.at -= 2 * MINUTE
    expect(earlyHomeAnswer(homeUrl(PRAHA))).toBeNull()
  })
})
