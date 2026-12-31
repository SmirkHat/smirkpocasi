import { expect, it } from 'vitest'
import { parseImgwRain } from './imgwNowcast'

const stamp = '2026-12-31T13:10Z'
const time = Date.parse(stamp)
const minute = 60_000
const raw = {
  radarTimestamp: stamp, diagnostics: { withinCoverage: true }, stale: false,
  status: 'RAINING_NOW', mmhApprox: 1.2,
  forecast: [
    { minutesAhead: 15, status: 'RAIN_EXPECTED', mmhApprox: 0.1 },
    { minutesAhead: 30, status: 'NONE', mmhApprox: null },
    { minutesAhead: 45, status: 'UNKNOWN', mmhApprox: 0 },
    { minutesAhead: 60, status: 'RAIN_EXPECTED', mmhApprox: null },
    { minutesAhead: 120, status: 'RAIN_EXPECTED', mmhApprox: 4 },
  ],
}

it('keeps only future rates and separates a dry hour from a missing one', () => {
  expect(parseImgwRain(raw, time + 16 * minute)).toEqual({
    time, rate: 1.2, steps: [{ time: time + 30 * minute, rate: 0 }, { time: time + 120 * minute, rate: 4 }],
  })
})

it('suppresses missing, stale and out-of-coverage radar data', () => {
  for (const data of [null, { ...raw, stale: true }, { ...raw, diagnostics: { withinCoverage: false } },
    { ...raw, status: 'NONE', forecast: [] }, { ...raw, diagnostics: {} }]) {
    expect(parseImgwRain(data, time)).toBeNull()
  }
  expect(parseImgwRain(raw, time - minute)).toBeNull()
  expect(parseImgwRain(raw, time + 20 * minute)).toBeNull()
})
