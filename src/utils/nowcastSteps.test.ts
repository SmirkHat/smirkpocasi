import { describe, expect, it } from 'vitest'
import { aladinNowcastSteps } from './nowcastSteps'

describe('aladinNowcastSteps', () => {
  const aladin = {
    nowCasting: {
      nowUtc: '2026-12-24 21:20:00',
      intervalMinutes: 10,
      nowIdx: 1,
      moments: [9, 1.2, 0, 3, null].map((rate) => ({ rainAmountMillimetersPerHour: rate })),
    },
  }

  it('turns rates into amounts and starts with the step in progress', () => {
    const steps = aladinNowcastSteps(aladin, Date.parse('2026-12-24T21:28:00Z'))
    expect(steps.map((step) => [step.time.toISOString().slice(11, 16), step.minutes, step.mm])).toEqual([
      ['21:20', 10, 0.2],
      ['21:30', 10, 0],
      ['21:40', 10, 0.5],
      ['21:50', 10, null],
    ])
  })

  it('has nothing to say once the nowcast is over or missing', () => {
    expect(aladinNowcastSteps(aladin, Date.parse('2026-12-24T23:00:00Z'))).toEqual([])
    expect(aladinNowcastSteps(null, 0)).toEqual([])
    expect(aladinNowcastSteps({ nowCasting: {} }, 0)).toEqual([])
  })
})
