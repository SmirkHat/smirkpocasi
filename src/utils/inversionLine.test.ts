import { describe, expect, it } from 'vitest'
import { inversionLine, type SunReport } from './inversionLine'

const THURSDAY = Date.parse('2026-12-24T09:00:00Z')

const churanov = { name: 'Churáňov', where: 'na Churáňově', elevation: 1118, distanceKm: 30 }
describe('sun above the clouds', () => {
  const sun: SunReport = { ...churanov, temperature: -2.4, measuredAt: '2026-12-24T08:40:00.000Z', safeUntil: null }

  it('says what is measured now and promises nothing', () => {
    const line = inversionLine(sun, THURSDAY)
    expect(line?.text).toBe('Dole je zataženo, na Churáňově svítí slunce.')
    expect(line?.details?.rows?.[0]).toEqual({ name: 'Churáňov', note: '1118 m, 30 km odsud', value: '−2°' })
    expect(line?.details?.text).toContain('do 9:40. Je to měření, ne předpověď')
  })

  it('disappears after an hour on an open page and on days with a warning', () => {
    expect(inversionLine(sun, THURSDAY + 41 * 60_000)).toBeNull()
    const warning = (hoursAhead: number) => [{ onset: new Date(THURSDAY + hoursAhead * 3_600_000).toISOString() }]
    expect(inversionLine(sun, THURSDAY, warning(-1))).toBeNull()
    expect(inversionLine(sun, THURSDAY, warning(4))).toBeNull()
    expect(inversionLine(sun, THURSDAY, warning(30))).not.toBeNull()
  })
})
