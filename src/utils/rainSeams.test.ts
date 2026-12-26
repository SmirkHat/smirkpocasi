import { describe, expect, it } from 'vitest'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { applyNowcast } from './nowcastDays'
import { rainOutlook } from './rainOutlook'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const EIGHT = Date.parse('2026-06-10T08:00:00+02:00')
const EMPTY = { method: 'weighted-mean' as const, result: null, inputs: [] }

/** A day from 8:00 on. `chances` are those of its hours, 1 mm in each hour from 15 %. */
function day(chances: number[]): ForecastDay {
  const hours = Array.from({ length: 30 }, (_, index): HourlyPoint => ({
    key: String(index), dayKey: '2026-06-10', time: new Date(EIGHT + index * HOUR), temperature: 15, precipMm: (chances[index] ?? 0) >= 15 ? 1 : 0,
    precipProb: chances[index] ?? 0, weatherCode: 3, windSpeed: null, windDirection: null, sources: [],
    calculations: () => ({ temperature: EMPTY, precipMm: EMPTY, precipProb: EMPTY, windSpeed: EMPTY, windDirection: EMPTY }),
  }))
  return { key: '2026-06-10', date: new Date(EIGHT), tempMin: 14, tempMax: 16, precipSum: 5, weatherCode: 3, hours }
}

/** The sentence `minutes` after 8:00, three minutes after a radar picture that gives twelve steps with these chances. */
function sentence(minutes: number, chances: number[], step: (at: number) => number, state = 'not-raining') {
  const now = EIGHT + minutes * MINUTE
  const near = Array.from({ length: 12 }, (_, index) => {
    const time = now + (index * 10 - 3) * MINUTE
    return { time: new Date(time), minutes: 10, mm: 0.2, probability: step(time) }
  })
  const { steps } = applyNowcast([day(chances)], near, now)
  return rainOutlook({ steps, currentRain: { state }, now })!.text
}

/** One sentence for every radar picture from 8:03 on. */
function everyPicture(count: number, chances: number[], step: (at: number) => number) {
  return Array.from({ length: count }, (_, index) => sentence(3 + index * 10, chances, step))
}

/** The amount shrinks as the hours pass, which is no change of mind. */
const withoutAmount = (text: string) => text.replace(/, asi [\d,]+ mm\.$/, '.').replace(/ Spadne asi [\d,]+ mm\.$/, '')

describe('the end of the ten-minute steps', () => {
  it('does not push the start of rain ahead of itself', () => {
    // Only the hourly forecast expects rain, from 11:00 on. The steps end at 10:00, 10:10, 10:20 and so on to 11:50.
    const told = everyPicture(12, [0, 0, 0, 60, 60, 60], () => 3).map(withoutAmount)
    expect(told[0]).toBe('Slabý déšť zhruba od 11:00 do 14:00.')
    expect(told.at(-1)).toBe('V příštích dvou hodinách může začít pršet, přestat by mělo kolem 14:00.')
    // No third sentence in between, so no start that moves.
    expect(new Set(told).size).toBe(2)
  })

  it('makes no second start out of the rain that follows doubtful hours', () => {
    // 25 % in ten minutes is 45 % in an hour: rain is possible, but no step of it is likely.
    const told = everyPicture(6, [0, 50, 60, 60, 60, 60], () => 25).map(withoutAmount)
    expect(new Set(told)).toEqual(new Set(['V příštích dvou hodinách může začít pršet, přestat by mělo kolem 14:00.']))
  })

  it('still tells rain apart that comes much later', () => {
    const text = sentence(3, [0, 0, 0, 0, 0, 0, 80, 80], () => 25)
    expect(text).toMatch(/^V příštích dvou hodinách může začít pršet\. /)
    expect(text).toContain('slabý déšť')
    expect(text).toContain('14:00 do 16:00')
    expect(text).toContain('asi 2 mm')
  })
})

describe('rain that is due any moment', () => {
  it('names no time that runs ahead of the clock', () => {
    // Every picture expects rain in its next step, and it does not come: "Kolem 8:10", "Kolem 8:20", "Kolem 8:30".
    const told = Array.from({ length: 6 }, (_, index) => {
      const minutes = 3 + index * 10
      return withoutAmount(sentence(minutes, [70, 70, 70, 70], (time) => (time > EIGHT + minutes * MINUTE ? 70 : 40)))
    })
    expect(new Set(told)).toEqual(new Set(['Každou chvíli začne nejspíš pršet, přestat by mělo kolem 12:00.']))
  })

  it('names the time as soon as it is more than ten minutes away', () => {
    const at = (minutes: number) => sentence(3, [70, 70, 70, 70], (time) => (time >= EIGHT + minutes * MINUTE ? 70 : 2))
    expect(at(10)).toMatch(/^Každou chvíli začne nejspíš pršet/)
    expect(at(20)).toMatch(/^Kolem 8:20 začne nejspíš pršet/)
  })
})
