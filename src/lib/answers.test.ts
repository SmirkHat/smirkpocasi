import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const PATH = '/api/air-quality'
let stored: Record<string, string>

/** Each test opens the page anew: what was in memory is gone, what was saved stays. */
async function openPage() {
  vi.resetModules()
  return import('./answers')
}

beforeEach(() => {
  stored = {}
  vi.useFakeTimers({ now: Date.parse('2027-01-01T10:00:00Z'), toFake: ['Date'] })
  vi.stubGlobal('window', {})
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => void (stored[key] = value),
    removeItem: (key: string) => void delete stored[key],
  })
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ stations: [1] })))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('asks once however many parts of the page want the answer', async () => {
  const { loadAnswer, readAnswer } = await openPage()
  await Promise.all([loadAnswer(PATH), loadAnswer(PATH)])
  await loadAnswer(PATH)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(readAnswer(PATH)).toMatchObject({ data: { stations: [1] }, loading: false, error: null })
})

it('opens with the answer of the last visit and brings a newer one', async () => {
  await (await openPage()).loadAnswer(PATH, { keep: true })
  vi.setSystemTime(Date.parse('2027-01-01T11:00:00Z'))
  vi.mocked(fetch).mockImplementation(async () => Response.json({ stations: [2] }))

  const { loadAnswer, readAnswer } = await openPage()
  expect(readAnswer(PATH)).toMatchObject({ data: { stations: [1] }, loading: true })
  await loadAnswer(PATH, { keep: true })
  expect(readAnswer(PATH).data).toEqual({ stations: [2] })
})

it('keeps what is on the page when a newer answer fails, and says so', async () => {
  const { loadAnswer, readAnswer } = await openPage()
  await loadAnswer(PATH)
  vi.mocked(fetch).mockImplementation(async () => new Response('', { status: 502 }))
  await loadAnswer(PATH, { freshMs: 0 })
  expect(readAnswer(PATH)).toMatchObject({ data: { stations: [1] }, loading: false, error: 'Server odpověděl chybou 502.' })
})

it('takes the request that the head script has already started', async () => {
  vi.stubGlobal('window', { __prefetch: { page: { url: PATH, response: Promise.resolve(Response.json({ stations: [3] })), at: Date.now() } } })
  const { loadAnswer, readAnswer } = await openPage()
  await loadAnswer(PATH)
  expect(fetch).not.toHaveBeenCalled()
  expect(readAnswer(PATH).data).toEqual({ stations: [3] })
})

it('ignores damaged storage', async () => {
  stored[`smirkpocasi:answer:${PATH}`] = '{"data":'
  expect((await openPage()).readAnswer(PATH).data).toBeNull()
})
