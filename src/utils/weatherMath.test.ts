import { expect, it } from 'vitest'
import { formatDayMinutes, pragueMinutesInZone } from './weatherMath'

it('tells the sources of the sunrise on the clock of the place', () => {
  const now = Date.parse('2026-12-25T12:00:00Z')
  const at = (time: string, zone: string) => {
    const [hour, minute] = time.split(':').map(Number)
    return formatDayMinutes(pragueMinutesInZone(hour * 60 + minute, zone, now))
  }
  expect(at('13:18', 'America/New_York')).toBe('07:18')
  expect(at('07:59', 'Europe/Prague')).toBe('07:59')
  // Sunrise in Tokyo comes on the evening before in Prague, sunset in Los Angeles after midnight.
  expect(at('22:47', 'Asia/Tokyo')).toBe('06:47')
  expect(at('01:48', 'America/Los_Angeles')).toBe('16:48')
})
