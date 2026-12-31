import { afterEach, beforeEach, expect, it, vi } from 'vitest'
let soilAt: typeof import('./soil').soilAt

const fetchMock = vi.fn<typeof fetch>()
const vinohrady = { kod: 727164, nazev: 'Vinohrady' }
const reading = { ku: 727164, date: '2026-12-30', unit: '% VVK', value: 36.7 }
const areas = (...items: typeof vinohrady[]) => Response.json({ features: items.map(attributes => ({ attributes })) })

beforeEach(async () => {
  soilAt = (await import('./soil')).soilAt
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-31T12:00:00Z'))
  vi.stubGlobal('fetch', fetchMock.mockReset())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.resetModules()
})

it('queries RÚIAN in lon,lat order without rounding and shares daily values by code', async () => {
  fetchMock.mockResolvedValueOnce(areas(vinohrady)).mockResolvedValueOnce(Response.json(reading))
    .mockResolvedValueOnce(areas(vinohrady))
  const place = () => soilAt(50.08001, 14.44001)
  const result = { ...reading, name: 'Vinohrady' }
  expect(await Promise.all([place(), place()])).toEqual([result, result])
  const query = new URL(String(fetchMock.mock.calls[0][0]))
  expect(query.searchParams.get('geometry')).toBe('14.44001,50.08001')
  expect(query.searchParams.get('inSR')).toBe('4326')
  expect(fetchMock.mock.calls[1][0]).toBe('https://agropocasi.cz/api/soil?code=727164')
  expect(await soilAt(50.08002, 14.44002)).toEqual(result)
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

it('skips foreign points and makes no guess on a cadastral boundary', async () => {
  expect(await soilAt(52, 13)).toBeNull()
  fetchMock.mockResolvedValueOnce(areas()).mockResolvedValueOnce(areas(vinohrady, { kod: 727415, nazev: 'Žižkov' }))
  expect(await soilAt(50, 12.2)).toBeNull()
  expect(await soilAt(50.081, 14.441)).toBeNull()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it.each([{ value: null }, { value: -1 }, { ku: 123456 }, { unit: '%' }, { date: '2026-12-28' }, { date: '2027-01-01' }])(
  'omits invalid or outdated data %o', async (change) => {
    fetchMock.mockResolvedValueOnce(areas(vinohrady)).mockResolvedValueOnce(Response.json({ ...reading, ...change }))
    expect(await soilAt(50.08, 14.44)).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  },
)

it('keeps zero, checks freshness at Prague midnight and hides a failed refresh', async () => {
  vi.setSystemTime(new Date('2026-12-31T22:59:00Z'))
  fetchMock.mockResolvedValueOnce(areas(vinohrady))
    .mockResolvedValueOnce(Response.json({ ...reading, date: '2026-12-29', value: 0 }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  expect((await soilAt(50.08, 14.44))?.value).toBe(0)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await soilAt(50.08, 14.44)).toBeNull()
  await vi.advanceTimersByTimeAsync(30 * 60_000)
  expect(await soilAt(50.08, 14.44)).toBeNull()
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

it('does not delay the rest of the page when RÚIAN stalls', async () => {
  fetchMock.mockReturnValueOnce(new Promise(() => {}))
  const answer = soilAt(49.82, 18.26)
  await vi.advanceTimersByTimeAsync(4500)
  expect(await answer).toBeNull()
})
