import { describe, expect, it } from 'vitest'
import { snowLine, type SnowReport } from './snowLine'

const THURSDAY = Date.parse('2026-12-24T09:00:00Z')
const FRIDAY = THURSDAY + 24 * 3_600_000

const churanov = { name: 'Churáňov', where: 'na Churáňově', elevation: 1118, distanceKm: 30 }
const snow = (changes: Partial<SnowReport> = {}, change: number | null = 0): SnowReport => ({
  measuredAt: '2026-12-24T06:00:00.000Z',
  safeUntil: null,
  isHere: false,
  stations: [{ ...churanov, cm: 30, change }, { name: 'Kubova Huť', where: 'v Kubově Huti', elevation: 997, distanceKm: 32, cm: 15, change: -2 }],
  ...changes,
})

describe('snow', () => {
  it('waits for a reason: fresh snow or a weekend ahead', () => {
    expect(snowLine(snow(), THURSDAY)).toBeNull()
    expect(snowLine(snow({ measuredAt: '2026-12-25T06:00:00.000Z' }), FRIDAY)?.text).toBe('Na Churáňově leží 30 cm sněhu (dnes v 7:00).')
    expect(snowLine(snow({}, 8), THURSDAY)?.text).toBe('Na Churáňově přibylo 8 cm sněhu, leží 30 cm.')
  })

  it('does not call yesterday’s snow fresh', () => {
    expect(snowLine(snow({}, 8), THURSDAY + 15 * 3_600_000)?.text).toBe('Na Churáňově leží 30 cm sněhu (včera v 7:00).')
    expect(snowLine(snow({ measuredAt: '2026-12-23T06:00:00.000Z' }, 8), THURSDAY)).toBeNull()
  })

  it('always tells what lies at a mountain place itself', () => {
    expect(snowLine(snow({ isHere: true }), THURSDAY)?.text).toBe('Na Churáňově leží 30 cm sněhu (dnes v 7:00).')
    expect(snowLine(snow({ isHere: true }), THURSDAY + 15 * 3_600_000)?.text).toBe('Na Churáňově leží 30 cm sněhu (včera v 7:00).')
  })

  it('forgets a measurement from the day before yesterday', () => {
    expect(snowLine(snow({ isHere: true }), THURSDAY + 36 * 3_600_000)).toBeNull()
    expect(snowLine(null, THURSDAY)).toBeNull()
  })

  it('lists the stations with time and source one tap away', () => {
    const details = snowLine(snow({}, 8), THURSDAY)?.details
    expect(details?.rows).toEqual([
      { name: 'Churáňov', note: '1118 m, 30 km odsud, za den +8 cm', value: '30 cm' },
      { name: 'Kubova Huť', note: '997 m, 32 km odsud, za den −2 cm', value: '15 cm' },
    ])
    expect(details?.credit.text).toBe('Měřeno 24. 12. v 7:00, ČHMÚ (CC BY 4.0)')
  })
})
