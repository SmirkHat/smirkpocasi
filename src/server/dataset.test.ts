import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDataset } from './dataset'

const SECOND = 1000
const MINUTE = 60 * SECOND

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 })
})

afterEach(() => {
  vi.useRealTimers()
})

const never = () => new Promise<string>(() => undefined)

async function waitFor<T>(promise: Promise<T>) {
  const startedAt = Date.now()
  let outcome: { value?: T; error?: string; ms: number } | null = null
  promise.then(
    (value) => (outcome = { value, ms: Date.now() - startedAt }),
    (error) => (outcome = { error: error.message, ms: Date.now() - startedAt }),
  )
  for (let step = 0; !outcome && step < 400; step += 1) await vi.advanceTimersByTimeAsync(50)
  return outcome as { value?: T; error?: string; ms: number } | null
}

describe('createDataset', () => {
  it('downloads once for concurrent requests and again after its lifetime', async () => {
    const load = vi.fn(async () => 'a')
    const data = createDataset({ ttlMs: 10 * MINUTE, load })
    await Promise.all([data.current(), data.current()])
    vi.advanceTimersByTime(9 * MINUTE)
    await data.current()
    expect(load).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(MINUTE)
    await data.current()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('refreshes ahead, so nobody waits when the lifetime ends', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockResolvedValueOnce('b')
    const data = createDataset({ ttlMs: 10 * MINUTE, load })
    await data.current()
    vi.advanceTimersByTime(5 * MINUTE)
    data.refreshAhead()
    expect(load).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2 * MINUTE)
    data.refreshAhead()
    await vi.advanceTimersByTimeAsync(0)
    vi.advanceTimersByTime(9 * MINUTE)
    expect(await data.current()).toBe('b')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('keeps the last good copy through an outage only as long as it is allowed to', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockRejectedValue(new Error('down'))
    const data = createDataset({ ttlMs: 10 * MINUTE, keepOnErrorMs: 60 * MINUTE, load })
    await data.current()
    vi.advanceTimersByTime(30 * MINUTE)
    expect(await data.current()).toBe('a')
    expect(await data.current()).toBe('a')
    expect(load).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(30 * MINUTE)
    await expect(data.current()).rejects.toThrow('down')
  })

  it('hands out at once what it has, and only starts the download that is due', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockImplementation(never)
    const data = createDataset({ ttlMs: 10 * MINUTE, keepOnErrorMs: 60 * MINUTE, load })
    expect(data.atHand()).toBeNull()
    await vi.advanceTimersByTimeAsync(0)
    expect(data.atHand()).toBe('a')
    vi.advanceTimersByTime(5 * MINUTE)
    expect(data.atHand()).toBe('a')
    expect(load).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(20 * MINUTE)
    expect(data.atHand()).toBe('a')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('hands out nothing older than `current` would, and leaves a failing source alone for a while', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockRejectedValue(new Error('down'))
    const data = createDataset({ ttlMs: 10 * MINUTE, keepOnErrorMs: 60 * MINUTE, load })
    await data.current()
    await vi.advanceTimersByTimeAsync(61 * MINUTE)
    for (let request = 0; request < 5; request += 1) {
      expect(data.atHand()).toBeNull()
      await vi.advanceTimersByTimeAsync(SECOND)
    }
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('does not reuse an old copy by default', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockRejectedValue(new Error('down'))
    const data = createDataset({ ttlMs: MINUTE, load })
    await data.current()
    vi.advanceTimersByTime(MINUTE)
    await expect(data.current()).rejects.toThrow('down')
  })

  it('serves the good copy after a short wait while a refresh hangs', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockImplementation(never)
    const data = createDataset({ ttlMs: 10 * MINUTE, keepOnErrorMs: 60 * MINUTE, load })
    await data.current()
    vi.advanceTimersByTime(11 * MINUTE)
    const answer = await waitFor(data.current())
    expect(answer?.value).toBe('a')
    expect(answer?.ms).toBeLessThanOrEqual(500)
  })

  it('costs one visitor a wait, not everybody, when the very first download hangs', async () => {
    const load = vi.fn<(previous: string | null, signal: AbortSignal) => Promise<string>>().mockImplementationOnce(never).mockResolvedValue('a')
    const data = createDataset({ ttlMs: 10 * MINUTE, load })
    const first = waitFor(data.current())
    await vi.advanceTimersByTimeAsync(4 * SECOND)
    expect(await waitFor(data.current())).toEqual({ value: 'a', ms: 0 })
    expect((await first)?.error).toMatch(/timeout/i)
    // The late failure of the first download must not count against the copy that came after it.
    vi.advanceTimersByTime(10 * MINUTE)
    expect((await waitFor(data.current()))?.value).toBe('a')
  })

  it('gives up on a hung download and aborts it', async () => {
    const load = vi.fn<(previous: string | null, signal: AbortSignal) => Promise<string>>(never)
    const data = createDataset({ ttlMs: 10 * MINUTE, load })
    const answer = await waitFor(data.current())
    expect(answer?.error).toMatch(/timeout/i)
    expect(answer?.ms).toBeLessThanOrEqual(10_100)
    expect(load.mock.calls[0][1].aborted).toBe(true)
  })

  it('starts again when a frozen instance wakes up, even though no timer has fired', async () => {
    const load = vi.fn().mockImplementationOnce(never).mockResolvedValue('a')
    const data = createDataset({ ttlMs: 10 * MINUTE, load })
    void data.current().catch(() => undefined)
    vi.setSystemTime(Date.now() + 2 * 60 * MINUTE)
    expect(await data.current()).toBe('a')
  })

  it('does not let a slow old download replace a newer one', async () => {
    let finishOld: (value: string) => void = () => undefined
    const load = vi.fn()
      .mockImplementationOnce(() => new Promise<string>((resolve) => (finishOld = resolve)))
      .mockResolvedValue('new')
    const data = createDataset({ ttlMs: 10 * MINUTE, load })
    const first = data.current()
    await vi.advanceTimersByTimeAsync(4 * SECOND)
    await data.current()
    finishOld('old')
    await first
    expect(await data.current()).toBe('new')
  })

  it('may keep an incomplete copy for a shorter time', async () => {
    const load = vi.fn().mockResolvedValueOnce('partial').mockResolvedValue('whole')
    const data = createDataset({ ttlMs: (value) => (value === 'whole' ? 60 * MINUTE : MINUTE), load })
    expect(await data.current()).toBe('partial')
    vi.advanceTimersByTime(MINUTE)
    expect(await data.current()).toBe('whole')
  })

  describe('with a schedule', () => {
    const START = 1_800_000_000_000
    const every = (minutes: number) => (value: number) => value + minutes * MINUTE

    it('asks when something newer should be out, and not before', async () => {
      const load = vi.fn(async () => Date.now())
      const data = createDataset({ ttlMs: 60 * MINUTE, renewsAt: every(10), load })
      await data.current()
      vi.advanceTimersByTime(10 * MINUTE - 1)
      data.refreshAhead()
      await data.current()
      expect(load).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(1)
      expect(await data.current()).toBe(START + 10 * MINUTE)
    })

    it.each([
      ['once a minute', 10, 5],
      ['rarely when it is an hour late', 70, 1],
    ])('asks for a late file %s', async (_name, age, calls) => {
      const load = vi.fn(async () => START - age * MINUTE)
      const data = createDataset({ ttlMs: 60 * MINUTE, renewsAt: every(10), load })
      for (let step = 0; step < 10; step += 1) {
        data.refreshAhead()
        await vi.advanceTimersByTimeAsync(30 * SECOND)
      }
      expect(load).toHaveBeenCalledTimes(calls)
    })

    it('does not wait for ever when a value names a time far ahead', async () => {
      const load = vi.fn(async () => START + 24 * 60 * MINUTE)
      const data = createDataset({ ttlMs: 15 * MINUTE, renewsAt: every(10), load })
      await data.current()
      vi.advanceTimersByTime(15 * MINUTE)
      await data.current()
      expect(load).toHaveBeenCalledTimes(2)
    })
  })
})
