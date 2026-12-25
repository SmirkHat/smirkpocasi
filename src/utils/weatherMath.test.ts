import { describe, expect, it } from 'vitest'
import { isNightHour } from './weatherCodes'
import { formatDayMinutes, pragueMinutesInZone, sunTimes } from './weatherMath'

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

describe('light and dark in the north', () => {
  const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
  const darkHours = (sunrise: string, sunset: string) => {
    const sun = sunTimes(sunrise, sunset)
    return HOURS.filter((hour) => isNightHour(hour, sun.sunrise, sun.sunset))
  }

  // Answers of Open-Meteo for 2026. Its own hourly `is_day` agrees, apart from the hour in which the sun rises or sets.
  it.each([
    ['Reykjavík, 21 June', '2026-06-21T02:57', '2026-06-22T00:02', [0, 1, 2]],
    ['Reykjavík, 21 December', '2026-12-21T11:21', '2026-12-21T15:30', HOURS.filter((hour) => hour < 11 || hour > 15)],
    ['Tromsø, 21 June', '2026-06-21T00:00', '2026-06-22T00:00', []],
    ['Tromsø, 21 December', '2026-12-21T00:00', '2026-12-21T00:00', HOURS],
    ['Longyearbyen, 21 June', '2026-06-21T00:00', '2026-06-22T00:00', []],
    ['Longyearbyen, 21 December', '2026-12-21T00:00', '2026-12-21T00:00', HOURS],
  ])('%s', (_place, sunrise, sunset, dark) => {
    expect(darkHours(sunrise, sunset)).toEqual(dark)
  })

  it('counts the first hours as light where the sun sets long after midnight', () => {
    expect(darkHours('2026-06-21T03:10', '2026-06-22T01:40')).toEqual([2])
  })

  it('makes do with times that lost their date, but does not guess between day and night', () => {
    expect(sunTimes(177, 2)).toEqual({ sunrise: 177, sunset: 1442 })
    expect(sunTimes(0, 0)).toEqual({ sunrise: null, sunset: null })
    expect(sunTimes(null, 930)).toEqual({ sunrise: null, sunset: 930 })
  })
})
