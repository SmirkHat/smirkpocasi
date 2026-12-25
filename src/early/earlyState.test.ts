import { afterEach, describe, expect, it, vi } from 'vitest'
import { headPrefetchScript } from '@/lib/headPrefetch'
import { firstAnswerUrl, homeUrl } from '@/lib/homeRequests'
import { LOCATION_KEY } from '@/store/weatherStore'
import { HOME_CACHE_KEY, withClientMeta } from '@/utils/homeBundles'
import { earlyState } from './earlyState'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const PRAHA = { name: 'Praha', lat: 50.0755, lon: 14.4378 }
const BRNO = { name: 'Brno', lat: 49.195, lon: 16.607 }

function answerFor(temperature: number, place = PRAHA, ago = 0) {
  return {
    consensus: { consensus: { temperature } },
    requestLat: Number(place.lat.toFixed(3)),
    requestLon: Number(place.lon.toFixed(3)),
    updatedAt: new Date(Date.now() - ago).toISOString(),
  }
}

function storedAgo(temperature: number, ago: number, place = PRAHA) {
  const at = Date.now() - ago
  return withClientMeta(answerFor(temperature, place, ago), new Headers({ Date: new Date(at).toUTCString() }), at)
}

type Answer = object | 'never' | 'broken'
type Visit = { place?: object | null; stored?: unknown; full?: Answer; first?: Answer }

/** Runs the real head script and returns what the early page would be drawn from, after every step that asks for it. */
async function visit({ place = PRAHA, stored, full = 'never', first = 'never' }: Visit) {
  const storage: Record<string, string> = {
    ...(place && { [LOCATION_KEY]: JSON.stringify(place) }),
    ...(stored !== undefined && { [HOME_CACHE_KEY]: typeof stored === 'string' ? stored : JSON.stringify(stored) }),
  }
  const drawn: ReturnType<typeof earlyState>[] = []
  const asked: string[] = []
  const window = { __drawEarly: () => drawn.push(earlyState()) }
  vi.stubGlobal('window', window)
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage[key] ?? null })
  new Function('window', 'document', 'location', 'localStorage', 'navigator', 'fetch', headPrefetchScript())(
    window,
    { documentElement: { style: { setProperty: () => undefined } } },
    { pathname: '/' },
    localStorage,
    {},
    async (url: string) => {
      asked.push(url)
      const answer = url.includes('view=quick') ? first : full
      if (answer === 'never') return new Promise(() => {})
      if (answer === 'broken') throw new TypeError('Failed to fetch')
      return Response.json(answer)
    },
  )
  window.__drawEarly()
  await new Promise((resolve) => setTimeout(resolve, 10))
  const known = drawn.at(-1)!
  return { asked, place: known.place, stage: known.stage, temperature: known.bundle?.consensus.consensus.temperature }
}

afterEach(() => vi.unstubAllGlobals())

describe('what is drawn before the app runs', () => {
  it('is the full answer as soon as it has come', async () => {
    expect(await visit({ full: answerFor(6), first: answerFor(5) })).toMatchObject({ stage: 'ready', temperature: 6 })
  })

  it('is the first answer until then, and the place alone without any', async () => {
    expect(await visit({ first: answerFor(5) })).toMatchObject({ stage: 'first', temperature: 5, asked: [homeUrl(PRAHA), firstAnswerUrl(PRAHA)] })
    for (const answer of ['never', 'broken', { quick: true, consensus: null }] as const) {
      expect(await visit({ first: answer, full: answer })).toMatchObject({ stage: 'blank', place: PRAHA })
    }
  })

  it('is a complete answer at once when the server still has one', async () => {
    expect(await visit({ first: { ...answerFor(5), quick: false } })).toMatchObject({ stage: 'ready', temperature: 5 })
    expect(await visit({ first: { ...answerFor(5), quick: false, stale: true } })).toMatchObject({ stage: 'first' })
  })

  it('is a stored forecast up to twelve hours old, and then nothing else is asked for but the full answer', async () => {
    expect(await visit({ stored: storedAgo(6, 2 * MINUTE) })).toMatchObject({ stage: 'ready', temperature: 6, asked: [homeUrl(PRAHA)] })
    expect(await visit({ stored: storedAgo(6, 40 * MINUTE), first: answerFor(5) })).toMatchObject({ stage: 'older', temperature: 6, asked: [homeUrl(PRAHA)] })
    expect(await visit({ stored: storedAgo(6, 13 * HOUR), first: answerFor(5) })).toMatchObject({ stage: 'first', temperature: 5 })
  })

  it('never belongs to another place', async () => {
    expect(await visit({ stored: storedAgo(6, MINUTE, BRNO) })).toMatchObject({ stage: 'blank', temperature: undefined })
  })

  it('survives whatever an older version or a broken storage left behind', async () => {
    const { clientMeta: _, ...withoutMeta } = storedAgo(6, 20 * HOUR)
    for (const stored of [withoutMeta, '{broken', 'null', '[]', '"text"', { requestLat: PRAHA.lat }]) {
      expect((await visit({ stored })).stage, JSON.stringify(stored)).toBe('blank')
    }
  })
})

describe('a first visit', () => {
  const located = (accuracy: string) => ({ ...answerFor(5), quick: true, place: { ...PRAHA, name: 'Prague', accuracy, source: 'ip' } })

  it('gets the place and its weather with one request, and the full answer for the same place after it', async () => {
    const { asked, ...known } = await visit({ place: null, first: located('ip') })
    expect(asked).toEqual(['/api/home?view=quick', homeUrl(PRAHA)])
    // The database behind it has English names only.
    expect(known).toMatchObject({ stage: 'first', temperature: 5, place: { name: 'Moje poloha', fullName: 'Prague' } })
  })

  it('leaves a guess that knows only the country to the app', async () => {
    const { asked, place } = await visit({ place: null, first: located('country') })
    expect(asked).toEqual(['/api/home?view=quick'])
    expect(place).toBeNull()
  })
})
