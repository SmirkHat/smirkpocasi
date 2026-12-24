import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settleWithQuorum, type AnswerStage } from './settleWithQuorum'

const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

async function settledAfter(delays: number[], stages: AnswerStage[]) {
  const startedAt = Date.now()
  let elapsed = -1
  const waiting = settleWithQuorum(delays.map(after), stages).then(() => {
    elapsed = Date.now() - startedAt
  })
  await vi.runAllTimersAsync()
  await waiting
  return elapsed
}

const since = (startedAt: number, ms: number) => () => Date.now() - startedAt >= ms

describe('settleWithQuorum', () => {
  it('returns as soon as everything is in, without waiting for a stage', async () => {
    expect(await settledAfter([10, 20, 30], [{ afterMs: 1100, ready: () => true }])).toBe(30)
  })

  it('leaves a straggler behind once the first stage is ready', async () => {
    expect(await settledAfter([10, 4000], [{ afterMs: 1100, ready: () => true }])).toBe(1100)
  })

  it('keeps waiting past the first stage until its condition holds', async () => {
    const ready = since(Date.now(), 1500)
    expect(await settledAfter([10, 1500, 4000], [{ afterMs: 1100, ready }])).toBe(1500)
  })

  it('falls back to a later stage with a weaker condition', async () => {
    const stages = [
      { afterMs: 1100, ready: () => false },
      { afterMs: 2500, ready: () => true },
    ]
    expect(await settledAfter([10, 4000], stages)).toBe(2500)
  })

  it('returns when everything finished even if no stage was ever ready', async () => {
    expect(await settledAfter([10, 1300], [{ afterMs: 1100, ready: () => false }])).toBe(1300)
  })
})
