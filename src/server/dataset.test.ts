import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDataset } from './dataset'

const MINUTE = 60_000
let now = 0

beforeEach(() => {
  now = 1_800_000_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createDataset', () => {
  it('downloads once for concurrent requests and again after its lifetime', async () => {
    const load = vi.fn(async () => 'a')
    const data = createDataset({ ttlMs: 10 * MINUTE, load })
    await Promise.all([data.current(), data.current()])
    now += 9 * MINUTE
    await data.current()
    expect(load).toHaveBeenCalledTimes(1)
    now += MINUTE
    await data.current()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('refreshes ahead, so nobody waits when the lifetime ends', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockResolvedValueOnce('b')
    const data = createDataset({ ttlMs: 10 * MINUTE, load })
    await data.current()
    now += 5 * MINUTE
    data.refreshAhead()
    expect(load).toHaveBeenCalledTimes(1)
    now += 2 * MINUTE
    data.refreshAhead()
    await vi.waitFor(async () => expect(await data.current()).toBe('b'))
    now += 9 * MINUTE
    expect(await data.current()).toBe('b')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('keeps the last good copy through an outage only as long as it is allowed to', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockRejectedValue(new Error('down'))
    const data = createDataset({ ttlMs: 10 * MINUTE, keepOnErrorMs: 60 * MINUTE, load })
    await data.current()
    now += 30 * MINUTE
    expect(await data.current()).toBe('a')
    expect(await data.current()).toBe('a')
    expect(load).toHaveBeenCalledTimes(2)
    now += 30 * MINUTE
    await expect(data.current()).rejects.toThrow('down')
  })

  it('does not reuse an old copy by default', async () => {
    const load = vi.fn().mockResolvedValueOnce('a').mockRejectedValue(new Error('down'))
    const data = createDataset({ ttlMs: MINUTE, load })
    await data.current()
    now += MINUTE
    await expect(data.current()).rejects.toThrow('down')
  })
})
