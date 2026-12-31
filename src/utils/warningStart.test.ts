import { expect, it } from 'vitest'
import { warningStart } from './warningStart'

const NOW = Date.parse('2026-12-24T18:00:00+01:00')

it('says when a warning starts, and nothing once it is in force', () => {
  expect(warningStart('2026-12-24T21:00:00+01:00', NOW)).toBe('od 21:00')
  expect(warningStart('2026-12-25T03:00:00+01:00', NOW)).toBe('zítra od 3:00')
  expect(warningStart('2026-12-26T00:30:00+01:00', NOW)).toBe('v sobotu od 0:30')
  expect(warningStart('2026-12-24T03:00:00+01:00', NOW)).toBeNull()
  expect(warningStart(null, NOW)).toBeNull()
})
