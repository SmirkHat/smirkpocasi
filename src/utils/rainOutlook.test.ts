import { describe, expect, it } from 'vitest'
import { hourWeatherCode, isWetHour, rainOutlook, upcomingHours } from './rainOutlook'

const HOUR = 3_600_000
const NOW = Date.parse('2026-06-10T08:20:00+02:00')
const FIRST = Date.parse('2026-06-10T08:00:00+02:00')

type Wet = Record<number, { mm: number; prob?: number | null; code?: number }>

/** 48 hours from 8:00; `wet` is keyed by hours since then. */
function hours(wet: Wet = {}, { temperature = 15, prob = 5, first = FIRST } = {}) {
  return Array.from({ length: 48 }, (_, index) => ({
    time: new Date(first + index * HOUR),
    precipMm: wet[index]?.mm ?? 0,
    precipProb: wet[index] ? (wet[index].prob === undefined ? 80 : wet[index].prob) : prob,
    temperature,
    weatherCode: wet[index]?.code ?? 3,
  }))
}

function spell(from: number, amounts: number[], extra: { prob?: number | null; code?: number } = {}): Wet {
  return Object.fromEntries(amounts.map((mm, index) => [from + index, { mm, ...extra }]))
}

function nowcast(...amounts: number[]) {
  return amounts.map((precip, index) => ({ time: new Date(FIRST + (20 + index * 10) * 60_000), precip }))
}

const text = (input: Partial<Parameters<typeof rainOutlook>[0]>) => rainOutlook({ hours: hours(), now: NOW, ...input })?.text

describe('isWetHour', () => {
  it('ignores the traces left over from averaging many models', () => {
    expect(isWetHour({ precipMm: 0.06, precipProb: 16 })).toBe(false)
    expect(isWetHour({ precipMm: 0.2, precipProb: 12 })).toBe(false)
  })

  it('accepts measurable rain, also when no source gives a probability', () => {
    expect(isWetHour({ precipMm: 0.2, precipProb: 45 })).toBe(true)
    expect(isWetHour({ precipMm: 0.2, precipProb: null })).toBe(true)
  })
})

describe('hourWeatherCode', () => {
  const hour = { time: new Date(FIRST), temperature: 10 }

  it('shows rain when it is expected although the vote ended on "cloudy"', () => {
    expect(hourWeatherCode({ ...hour, precipMm: 1, precipProb: 80, weatherCode: 3 })).toBe(61)
    expect(hourWeatherCode({ ...hour, precipMm: 4, precipProb: 80, weatherCode: 3 })).toBe(63)
    expect(hourWeatherCode({ ...hour, precipMm: 1, precipProb: 80, weatherCode: 3, temperature: -2 })).toBe(71)
  })

  it('does not show drizzle for a trace the text calls dry', () => {
    expect(hourWeatherCode({ ...hour, precipMm: 0.05, precipProb: 25, weatherCode: 51 })).toBe(3)
  })

  it('leaves every other code alone', () => {
    expect(hourWeatherCode({ ...hour, precipMm: 1, precipProb: 80, weatherCode: 63 })).toBe(63)
    expect(hourWeatherCode({ ...hour, precipMm: 0, precipProb: 5, weatherCode: 1 })).toBe(1)
    expect(hourWeatherCode({ ...hour, precipMm: 0.05, precipProb: 25, weatherCode: 95 })).toBe(95)
    expect(hourWeatherCode({ ...hour, precipMm: null, precipProb: null, weatherCode: 51 })).toBe(51)
  })
})

describe('upcomingHours', () => {
  it('starts with the hour in progress', () => {
    const result = upcomingHours(hours(), NOW + 2 * HOUR)
    expect(result).toHaveLength(24)
    expect(result[0].time.getTime()).toBe(FIRST + 2 * HOUR)
  })
})

describe('rainOutlook without rain', () => {
  it('says so for the whole day ahead', () => {
    expect(rainOutlook({ hours: hours(), now: NOW })).toEqual({ text: 'Dalších 24 hodin bez deště.', wet: false })
  })

  it('names the highest probability when it is worth knowing', () => {
    expect(text({ hours: hours({}, { prob: 38 }) })).toBe('Dalších 24 hodin nejspíš bez deště, pravděpodobnost nejvýš 38 %.')
  })

  it('does not speak of rain in frost', () => {
    expect(text({ hours: hours({}, { temperature: -4 }) })).toBe('Dalších 24 hodin beze srážek.')
  })

  it('does not promise a day when the data ends sooner', () => {
    expect(text({ hours: hours().slice(0, 4) })).toBe('Další 4 hodiny bez deště.')
    expect(rainOutlook({ hours: hours().slice(0, 1), now: NOW })).toBeNull()
    expect(rainOutlook({ hours: [], now: NOW })).toBeNull()
  })

  it('ignores rain later than 24 hours from now', () => {
    expect(text({ hours: hours(spell(30, [3, 3])) })).toBe('Dalších 24 hodin bez deště.')
  })
})

describe('rainOutlook with rain ahead', () => {
  it('gives the start, the end and the amount', () => {
    expect(text({ hours: hours(spell(6, [1.2, 3, 0.4])) })).toBe('Déšť zhruba od 14:00 do 17:00, asi 5 mm.')
  })

  it('names one hour as a point in time and leaves tiny amounts out', () => {
    expect(text({ hours: hours(spell(6, [0.4])) })).toBe('Slabý déšť kolem 14:00.')
  })

  it('says "možná" when no hour reaches 60 %', () => {
    expect(text({ hours: hours(spell(6, [0.4], { prob: 45 })) })).toBe('Možná slabý déšť kolem 14:00.')
  })

  it('tells the coming night from tomorrow', () => {
    expect(text({ hours: hours(spell(18, [0.3, 0.3])) })).toBe('Slabý déšť v noci zhruba od 2:00 do 4:00.')
    expect(text({ hours: hours(spell(22, [0.3])) })).toBe('Slabý déšť zítra kolem 6:00.')
  })

  it('keeps one spell together over a single dry hour', () => {
    expect(text({ hours: hours(spell(6, [0.4, 0, 0.4])) })).toBe('Slabý déšť zhruba od 14:00 do 17:00.')
  })

  it('leaves the end open when the rain outlasts the window', () => {
    expect(text({ hours: hours(spell(20, Array(10).fill(3))) })).toBe('Déšť v noci zhruba od 4:00, asi 12 mm.')
  })

  it('does not hide a much heavier spell behind the first drizzle', () => {
    expect(text({ hours: hours({ ...spell(3, [0.3]), ...spell(10, [9, 5]) }) })).toBe(
      'Slabý déšť kolem 11:00. Silný déšť zhruba od 18:00 do 20:00, asi 14 mm.',
    )
  })

  it.each([
    [73, 15, 'Slabé sněžení kolem 14:00.'],
    [66, 0, 'Mrznoucí déšť kolem 14:00.'],
    [95, 22, 'Bouřky kolem 14:00.'],
    [3, -3, 'Slabé sněžení kolem 14:00.'],
    [3, 1, 'Déšť se sněhem kolem 14:00.'],
  ])('names the kind of precipitation for code %i at %i °C', (code, temperature, expected) => {
    expect(text({ hours: hours(spell(6, [0.8], { code }), { temperature }) })).toBe(expected)
  })
})

describe('rainOutlook with the ČHMÚ nowcast', () => {
  it('uses its ten-minute times for the start', () => {
    expect(text({ hours: hours(spell(1, [1, 1])), nowcast: nowcast(0, 0, 0.8, 1.5) })).toBe(
      'Kolem 8:40 začne nejspíš pršet a přestane kolem 11:00.',
    )
  })

  it('calls rain the hourly forecast does not know a short shower', () => {
    expect(text({ nowcast: nowcast(0, 0, 0.8, 0) })).toBe('Kolem 8:40 může krátce sprchnout.')
  })

  it('does not warn about a step that has already passed', () => {
    expect(rainOutlook({ hours: hours(), nowcast: nowcast(2, 0, 0, 0), now: NOW + 8 * 60_000 })?.text).toBe('Dalších 24 hodin bez deště.')
  })
})

describe('rainOutlook while it rains', () => {
  const raining = { state: 'raining' }

  it('takes the end from the nowcast when the next hour is dry', () => {
    expect(text({ currentRain: raining, hours: hours(spell(0, [1])), nowcast: nowcast(2, 1, 1, 0, 0) })).toBe(
      'Prší, přestat by mělo kolem 8:50.',
    )
  })

  it('takes the end from the hourly forecast otherwise', () => {
    expect(text({ currentRain: raining, hours: hours(spell(0, [1, 2, 1])), nowcast: nowcast(2, 2, 2, 2) })).toBe(
      'Prší, přestat by mělo kolem 11:00.',
    )
  })

  it('admits when no end is in sight', () => {
    expect(text({ currentRain: raining, hours: hours(spell(0, Array(30).fill(2))) })).toBe(
      'Prší a dalších 24 hodin to nejspíš nepřestane.',
    )
  })

  it('is careful with a single unconfirmed gauge', () => {
    expect(text({ currentRain: { state: 'probably-raining' }, hours: hours(spell(0, [1])) })).toBe(
      'Nejspíš prší, přestat by mělo kolem 9:00.',
    )
  })

  it('trusts a confident forecast only when neither a gauge nor the nowcast can tell', () => {
    const wetNow = { hours: hours(spell(0, [3, 3])) }
    expect(text(wetNow)).toBe('Nejspíš prší, přestat by mělo kolem 10:00.')
    expect(text({ ...wetNow, currentRain: { state: 'not-raining' } })).toBe('Déšť kolem 9:00, asi 3 mm.')
    expect(text({ ...wetNow, nowcast: nowcast(0, 0, 0) })).toBe('Déšť kolem 9:00, asi 3 mm.')
    expect(text({ hours: hours(spell(0, [3, 3], { prob: 45 })) })).toBe('Možná déšť kolem 9:00, asi 3 mm.')
  })

  it('speaks of snow in frost', () => {
    expect(text({ currentRain: raining, hours: hours(spell(0, [1]), { temperature: -2 }) })).toBe(
      'Sněží, přestat by mělo kolem 9:00.',
    )
  })
})
