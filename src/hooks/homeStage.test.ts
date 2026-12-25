import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { stageOf } from './useHomeBundle'

const NOW = Date.parse('2026-12-25T18:00:00Z')
const MINUTE = 60_000
const answer = (ageMinutes: number, more = {}) => ({ clientMeta: { receivedAt: new Date(NOW - ageMinutes * MINUTE).toISOString(), ageAtReceiptMs: 0 }, ...more })
const stage = (known: Partial<Parameters<typeof stageOf>[0]>) => stageOf({ bundle: null, standIn: null, isWaiting: false, hasFailed: false, ...known })

beforeEach(() => vi.useFakeTimers({ now: NOW }))
afterEach(() => vi.useRealTimers())

it('calls the full answer current until a newer one fails and five minutes are over', () => {
  expect(stage({ bundle: answer(1) })).toBe('ready')
  expect(stage({ bundle: answer(4), hasFailed: true })).toBe('ready')
  expect(stage({ bundle: answer(6), hasFailed: true })).toBe('offline')
})

it('calls the first answer an estimate, unless the server had a complete one', () => {
  expect(stage({ standIn: answer(0, { quick: true }), isWaiting: true })).toBe('first')
  expect(stage({ standIn: answer(0, { quick: true }), hasFailed: true })).toBe('rough')
  expect(stage({ standIn: answer(0, { quick: false }), isWaiting: true })).toBe('ready')
  expect(stage({ standIn: answer(0, { quick: false }), hasFailed: true })).toBe('ready')
})

it('never passes a stand-in from earlier for the weather of now', () => {
  for (const quick of [true, false, undefined]) {
    expect(stage({ standIn: answer(180, { quick }), isWaiting: true }), `${quick}`).toBe('older')
    expect(stage({ standIn: answer(180, { quick }), hasFailed: true }), `${quick}`).toBe('offline')
  }
})

it('waits without anything, and gives up without anything', () => {
  expect(stage({ isWaiting: true })).toBe('blank')
  expect(stage({ hasFailed: true })).toBe('failed')
})
