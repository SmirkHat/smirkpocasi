import { describe, expect, it } from 'vitest'
import { normalizeOpenMeteo } from '../api/normalizers/openmeteo'
import { extractForecastSeries, slimOpenMeteoHourly } from './forecastSeries'
import { buildMergedForecastDays, daysFromToday } from './hourlyForecast'

const HOUR = 60 * 60 * 1000

/** Open-Meteo style block: `count` hours from `start`, all stamped with one offset, temperature = UTC hour. */
function openMeteoAnswer(start: string, count: number, utcOffsetSeconds: number) {
  const first = Date.parse(start)
  const instants = Array.from({ length: count }, (_, hour) => new Date(first + hour * HOUR))
  return {
    utc_offset_seconds: utcOffsetSeconds,
    hourly: {
      time: instants.map((instant) => new Date(instant.getTime() + utcOffsetSeconds * 1000).toISOString().slice(0, 16)),
      temperature_2m: instants.map((instant) => instant.getUTCHours()),
    },
  }
}

function seriesFrom(raw: unknown) {
  return extractForecastSeries({ id: 'icon_d2', name: 'ICON-D2', weight: 5 }, normalizeOpenMeteo(raw), new Set())
}

describe('first day of the forecast', () => {
  const aladin = {
    id: 'aladin',
    weight: 5,
    kind: 'aladin',
    // The 18 UTC run is the newest one until the morning run arrives.
    data: { forecastTimeIso: '2026-12-24 19:00:00', parameterValues: { TEMPERATURE: Array(54).fill(6) } },
  }
  const halfPastMidnight = Date.parse('2026-12-25T00:30:00+01:00')
  const answer = openMeteoAnswer('2026-12-24T23:00:00Z', 48, 3600)

  it('is today even when the newest model run started yesterday', () => {
    const { days } = buildMergedForecastDays({ ...answer, utcOffsetSeconds: 3600, forecastSeries: [aladin] })
    expect(days[0].key).toBe('2026-12-24')

    const shown = daysFromToday(days, 'Europe/Prague', halfPastMidnight)
    expect(shown[0].key).toBe('2026-12-25')
    expect(shown[0].hours).toHaveLength(24)
  })
})

describe('last day of the forecast', () => {
  const dayMs = 24 * HOUR
  const offsetAt = (instant: number, zone: string) => {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(instant)
    return Number(name.find((part) => part.type === 'timeZoneName')?.value.slice(3, 6) ?? 0) * HOUR
  }
  const midnight = (instant: number, zone: string) => Math.floor((instant + offsetAt(instant, zone)) / dayMs) * dayMs - offsetAt(instant, zone)
  /** Eight whole days from the zone's midnight, stamped with the offset it has now, as Open-Meteo sends them. */
  const answerFor = (now: number, zone: string) =>
    openMeteoAnswer(new Date(midnight(now, zone)).toISOString(), 8 * 24, offsetAt(now, zone) / 1000)

  /** The page asks the models for days in Prague and the baseline for days of the place. */
  function shownAt(now: number, timeZone: string) {
    const baseline = slimOpenMeteoHourly(answerFor(now, timeZone))
    const { days } = buildMergedForecastDays({
      hourly: baseline,
      utcOffsetSeconds: baseline?.utc_offset_seconds,
      timeZone,
      forecastSeries: [seriesFrom(answerFor(now, 'Europe/Prague'))],
    })
    return daysFromToday(days, timeZone, now)
  }

  it.each([
    ['Helsinki', 'Europe/Helsinki', '2026-12-25T12:00:00Z', '2026-12-25', '2026-12-31'],
    ['Tokyo', 'Asia/Tokyo', '2026-12-25T03:00:00Z', '2026-12-25', '2026-12-31'],
    ['Tokyo, already tomorrow there', 'Asia/Tokyo', '2026-12-25T20:00:00Z', '2026-12-26', '2027-01-01'],
    ['New York', 'America/New_York', '2026-12-25T12:00:00Z', '2026-12-25', '2026-12-31'],
    ['Praha', 'Europe/Prague', '2026-12-25T12:00:00Z', '2026-12-25', '2026-12-31'],
    ['Praha before summer time', 'Europe/Prague', '2027-03-25T12:00:00Z', '2027-03-25', '2027-03-31'],
    ['Praha, last day before it', 'Europe/Prague', '2027-03-27T12:00:00Z', '2027-03-27', '2027-04-02'],
  ])('is the seventh from today, with all its hours: %s', (_, zone, now, first, last) => {
    const shown = shownAt(Date.parse(now), zone)
    expect(shown.map((day) => day.key)).toHaveLength(7)
    expect([shown[0].key, shown[6].key]).toEqual([first, last])
    expect(shown[6].hours).toHaveLength(24)
  })
})

describe('clock changes', () => {
  // On Saturday 24 October 2026 Prague is still at +2, and Open-Meteo stamps Monday's hours with +2 as well.
  const beforeAutumnChange = openMeteoAnswer('2026-10-23T22:00:00Z', 96, 7200)

  it('keeps model hours past the change at the instant they belong to', () => {
    const { days } = buildMergedForecastDays({ forecastSeries: [seriesFrom(beforeAutumnChange)] })
    const hours = days.flatMap((day) => day.hours)
    expect(hours).toHaveLength(96)
    for (const hour of hours) expect(hour.temperature).toBe(hour.time.getUTCHours())
  })

  it('gives the autumn change day its 25 hours', () => {
    const { days } = buildMergedForecastDays({ forecastSeries: [seriesFrom(beforeAutumnChange)] })
    expect(days.find((day) => day.key === '2026-10-25')?.hours).toHaveLength(25)
  })
})

describe('a place outside the Prague time zone', () => {
  it('splits the days at its own midnight', () => {
    const answer = openMeteoAnswer('2026-12-24T05:00:00Z', 48, -5 * 3600)
    const { days } = buildMergedForecastDays({ ...answer, utcOffsetSeconds: -5 * 3600, timeZone: 'America/New_York' })
    expect(days.map((day) => [day.key, day.hours.length])).toEqual([
      ['2026-12-24', 24],
      ['2026-12-25', 24],
    ])
    expect(days[0].hours[0].time.toISOString()).toBe('2026-12-24T05:00:00.000Z')
  })
})

describe('places whose clock is not a whole number of hours from UTC', () => {
  // Open-Meteo cuts the offset to whole hours: these are the first hours it really labels 00:00 there.
  it.each([
    ['Kolkata', 19800, '2026-12-24T19:00:00.000Z'],
    ['Kathmandu', 20700, '2026-12-24T19:00:00.000Z'],
    ["St. John's", -12600, '2026-12-25T03:00:00.000Z'],
    ['Adelaide', 37800, '2026-12-24T14:00:00.000Z'],
  ])('puts the hours of %s where the other models have them', (_name, utcOffsetSeconds, firstHour) => {
    const hourly = { time: ['2026-12-25T00:00', '2026-12-25T01:00'], temperature_2m: [16.7, 16.4] }
    const { days } = buildMergedForecastDays({ hourly, utcOffsetSeconds })
    expect(days.flatMap((day) => day.hours)[0].time.toISOString()).toBe(firstHour)
  })
})
