import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expiresAfter, sharedRun, untilNextOpenMeteoStep } from './sharedRuns'

const at = (time: string) => Date.parse(`2026-12-24T${time}Z`)
const PLACE = { lat: 49.123, lon: 16.6 }

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(at('21:36:00'))
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('sharedRun', () => {
  it('shares a call between concurrent requests and repeats until it expires', async () => {
    const run = vi.fn(async () => 'x')
    const ask = () => sharedRun('shared', PLACE, run, expiresAfter(60_000))
    await Promise.all([ask(), ask(), ask()])
    vi.mocked(Date.now).mockReturnValue(at('21:36:59'))
    await ask()
    expect(run).toHaveBeenCalledTimes(1)
    vi.mocked(Date.now).mockReturnValue(at('21:37:00'))
    await ask()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('keeps an unfinished call shared however long it takes', async () => {
    let finish: (value: string) => void = () => undefined
    const run = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)))
    const first = sharedRun('slow', PLACE, run, expiresAfter(1000))
    vi.mocked(Date.now).mockReturnValue(at('21:36:30'))
    const second = sharedRun('slow', PLACE, run, expiresAfter(1000))
    finish('done')
    expect(await Promise.all([first, second])).toEqual(['done', 'done'])
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('retries a failure after 45 s, not after the full lifetime', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('429')).mockResolvedValue('ok')
    const ask = () => sharedRun('failing', PLACE, run, expiresAfter(15 * 60_000))
    await expect(ask()).rejects.toThrow('429')
    vi.mocked(Date.now).mockReturnValue(at('21:36:44'))
    await expect(ask()).rejects.toThrow('429')
    vi.mocked(Date.now).mockReturnValue(at('21:36:45'))
    await expect(ask()).resolves.toBe('ok')
  })
})

describe('untilNextOpenMeteoStep', () => {
  const answer = (time: string) => ({ current: { time: `2026-12-24T${time}` }, utc_offset_seconds: 3600 })

  it('ends with the quarter hour the answer describes', () => {
    expect(untilNextOpenMeteoStep(answer('22:30'), at('21:36:00'))).toBe(at('21:45:00'))
  })

  it('does not keep the previous step when the upstream clock is a moment behind', () => {
    expect(untilNextOpenMeteoStep(answer('22:30'), at('21:45:01'))).toBe(at('21:45:00'))
  })

  it('uses the request time for models that have no current block or move it hourly', () => {
    expect(untilNextOpenMeteoStep({}, at('21:36:00'))).toBe(at('21:45:00'))
    expect(untilNextOpenMeteoStep(answer('22:00'), at('21:36:00'))).toBe(at('21:45:00'))
  })
})
