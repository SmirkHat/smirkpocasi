import { afterEach, describe, expect, it, vi } from 'vitest'
import { homeUrl } from '../src/lib/homeRequests'
import { onFakeClock } from '../src/server/fakeClock.testing'
import { MIDNIGHT, chmiMap, chmiOpenData, upstreams } from '../src/server/upstreams.testing'
import { nextRequest } from '../src/utils/nextRequest'
// Loads the whole server before the first test starts, so that a busy machine does not use up the time limit of that test.
import './home'

const SECOND = 1000
const START = MIDNIGHT + (10 * 60 + 52) * 60 * SECOND
const REGULAR_REFRESH_MS = 5 * 60 * SECOND

const elapsed = () => Math.round((Date.now() - START) / 100) / 10
const answerAfter = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const never = () => new Promise<never>(() => undefined)

type Shown = { at: number; stations: number | null; partial: boolean; missing: boolean; cacheControl: string }

type Delay = number | 'never' | 'down'

/** Every file of ČHMÚ comes after `delay()`; 'down' is an immediate error. Its two services usually share the trouble. */
async function startServer(delay: () => Delay, delayOfOpenData = delay) {
  // Starts the clock again for the second server of a test.
  vi.useRealTimers()
  vi.useFakeTimers({ now: START })
  const trouble = async <T,>(wait: Delay, answer: () => T) => {
    if (wait === 'down') return new Response('', { status: 503 })
    await (wait === 'never' ? never() : answerAfter(wait))
    return answer()
  }
  vi.stubGlobal('fetch', upstreams({
    now: START,
    chmiOpenData: () => trouble(delayOfOpenData(), () => chmiOpenData(Date.now(), 32, 3)),
    chmiMap: (element) => trouble(delay(), () => chmiMap(Date.now(), 22, 3)(element)),
  }))
  vi.resetModules()
  const { default: handler } = await import('./home')

  return async function ask(isFollowUp: boolean, place = { lat: 50.075, lon: 14.438 }): Promise<{ body: any; shown: Shown }> {
    const query = Object.fromEntries(new URL(homeUrl(place, false, isFollowUp), 'http://local').searchParams)
    const headers: Record<string, string> = {}
    const { value: body } = await onFakeClock(
      new Promise<any>((resolve, reject) => {
        const res = { setHeader: (name: string, value: string) => (headers[name] = value), status: () => res, json: resolve }
        Promise.resolve(handler({ method: 'GET', query }, res)).catch(reject)
      }),
    )
    const { consensus, partial, stationsMissing } = body
    return { body, shown: { at: elapsed(), stations: consensus.temperatureMeasurement?.stations ?? null, partial, missing: stationsMissing, cacheControl: headers['Cache-Control'] } }
  }
}

/** What stands on an open page, answer by answer, with the request rules of the page itself. */
async function visit(ask: Awaited<ReturnType<typeof startServer>>, seconds: number) {
  const answers: Shown[] = []
  let isFollowUp = false
  while (elapsed() < seconds) {
    const { body, shown } = await ask(isFollowUp)
    answers.push(shown)
    const next = nextRequest(body, isFollowUp)
    isFollowUp = next?.isFollowUp ?? false
    await vi.advanceTimersByTimeAsync(next?.afterMs ?? REGULAR_REFRESH_MS)
  }
  return answers
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('/api/home while ČHMÚ is slow', () => {
  it('answers after 3 s without a ČHMÚ that needs 4 s, says so, and has it in the follow-up', async () => {
    const [first, second, ...rest] = await visit(await startServer(() => 4 * SECOND), 60)
    expect(first).toEqual({ at: 3, stations: null, partial: true, missing: true, cacheControl: 'no-store' })
    expect(second).toMatchObject({ stations: 5, partial: false, missing: false })
    expect(second.at).toBeLessThan(6)
    expect(rest).toEqual([])
  })

  it('is still incomplete while ČHMÚ is on its way when the warnings are down, and complete after the follow-up', async () => {
    const ask = await startServer(() => 4 * SECOND)
    const sources = fetch
    vi.stubGlobal('fetch', async (url: string) => (url.includes('vystrahy-cr.chmi.cz') ? new Response('', { status: 503 }) : sources(url)))
    const [first, second] = await visit(ask, 10)
    expect(first).toEqual({ at: 3, stations: null, partial: true, missing: true, cacheControl: 'no-store' })
    // Kept as long as the failed warnings are remembered, not for the usual 90 s.
    expect(second).toMatchObject({ stations: 5, partial: false, missing: false, cacheControl: expect.stringMatching(/^public, s-maxage=4\d$/) })
  })

  it('takes the service that answers first when the other one hangs', async () => {
    const [mapOnly] = await visit(await startServer(() => 0, () => 'never'), 10)
    expect(mapOnly).toMatchObject({ stations: 5, partial: false })
    expect(mapOnly.at).toBeLessThan(2)
    const [openDataOnly] = await visit(await startServer(() => 'never', () => 0), 10)
    expect(openDataOnly).toMatchObject({ stations: 1, partial: false })
    expect(openDataOnly.at).toBeLessThan(2)
    const [, followUp] = await visit(await startServer(() => 3.5 * SECOND, () => 'never'), 30)
    expect(followUp).toMatchObject({ stations: 5, partial: false })
  })

  it('lets the follow-up wait for a ČHMÚ that needs 10 s', async () => {
    const [first, second] = await visit(await startServer(() => 9.5 * SECOND), 60)
    expect(first).toMatchObject({ at: 3, partial: true, missing: true, cacheControl: 'no-store' })
    expect(second).toMatchObject({ stations: 5, partial: false, missing: false })
    // Counted from the first request, not from the follow-up.
    expect(second.at).toBeLessThan(11)
  })

  it('gives up on a ČHMÚ that never answers before the page does, and tries again a minute later', async () => {
    let recovered = false
    const ask = await startServer(() => (recovered ? 0 : 'never'))
    const recovery = setTimeout(() => (recovered = true), 40 * SECOND)
    const answers = await visit(ask, 180)
    clearTimeout(recovery)

    const [first, second, third] = answers
    expect(first).toMatchObject({ at: 3, partial: true, missing: true, cacheControl: 'no-store' })
    expect(second).toMatchObject({ stations: null, partial: false, missing: true })
    expect(second.at).toBeLessThan(20)
    // Complete, but no cache may keep it for longer than a failure is remembered.
    const seconds = Number(second.cacheControl.match(/^public, s-maxage=(\d+)$/)![1])
    expect(second.at + seconds).toBeLessThanOrEqual(3 + 45)
    expect(third).toMatchObject({ stations: 5, missing: false })
    expect(third.at - 40).toBeLessThan(60)
  })

  it('shows ČHMÚ to everybody within a minute and a half of its recovery', async () => {
    let recoveredAt = Number.POSITIVE_INFINITY
    const ask = await startServer(() => (elapsed() >= recoveredAt ? 0 : 'down'))
    const { shown } = await ask(false)
    expect(shown).toMatchObject({ stations: null, partial: false, missing: true })
    expect(shown.cacheControl).toMatch(/^public, s-maxage=4\d$/)

    recoveredAt = 1
    const answers = await visit(ask, 150)
    const [healthy] = answers.filter(({ stations }) => stations)
    expect(healthy.at).toBeLessThan(90)
  })

  it.each([true, false])('does not make another visitor wait as long as the follow-up, with Open-Meteo working: %s', async (hasQuota) => {
    const ask = await startServer(() => 'never')
    const sources = fetch
    vi.stubGlobal('fetch', async (url: string) => (!hasQuota && url.includes('open-meteo.com') ? new Response('', { status: 429 }) : sources(url)))
    expect((await ask(false)).shown).toMatchObject({ at: hasQuota ? 3 : 5, partial: true })
    await vi.advanceTimersByTimeAsync(4 * SECOND)
    const before = elapsed()
    const { shown } = await ask(false)
    expect(shown.partial).toBe(true)
    expect(shown.at - before).toBeLessThanOrEqual(6.1)
  })
})

describe('/api/home where there is no ČHMÚ station', () => {
  it('is complete without it and asks no more often', async () => {
    const ask = await startServer(() => 0)
    // Regensburg: inside the rectangle of ČHMÚ, but over 80 km from every station of this test.
    const { body } = await ask(false, { lat: 49.02, lon: 12.1 })
    expect(body).toMatchObject({ stationsMissing: false, partial: false })
    expect(nextRequest(body, false)).toBeNull()
  })
})
