import { describe, expect, it } from 'vitest'
import { dayOutlook, dayRainTotal } from './dayOutlook'
import { formatRainAmount } from './formatters'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { applyNowcast } from './nowcastDays'
import type { RainStep } from './rainOutlook'
import { hourWeatherCode, isWetHour, rainOutlook } from './rainOutlook'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const FIRST = Date.parse('2026-06-10T08:00:00+02:00')
const NOW = FIRST + 20 * MINUTE
const ZONE = 'Europe/Prague'

/** 12 hours from 8:00 with the same chance and amount in each. */
function day(precipProb: number, precipMm: number): ForecastDay {
  const empty = { method: 'weighted-mean' as const, result: precipMm, inputs: [] }
  const hours = Array.from({ length: 12 }, (_, index): HourlyPoint => ({
    key: String(index),
    dayKey: '2026-06-10',
    time: new Date(FIRST + index * HOUR),
    temperature: 15,
    precipMm,
    precipProb,
    windSpeed: null,
    windDirection: null,
    weatherCode: 3,
    sources: [],
    calculations: () => ({ temperature: empty, precipMm: empty, precipProb: empty, windSpeed: empty, windDirection: empty }),
  }))
  return { key: '2026-06-10', date: new Date(FIRST), tempMin: 15, tempMax: 15, precipSum: precipMm * 12, weatherCode: 3, hours }
}

/** Ten-minute steps from 8:20 to 10:20, each with a chance and a rate in mm/h. */
function nowcast(chances: number[], rate = 1.2): RainStep[] {
  return chances.map((probability, index) => ({ time: new Date(NOW + index * 10 * MINUTE), minutes: 10, mm: rate / 6, probability }))
}

const DRY = Array(12).fill(5)
const RAIN_FROM_NINE = [5, 5, 5, 5, ...Array(8).fill(90)]

/** Measured: a whole hour of six steps has 2.4 times the odds of its likeliest ten minutes. */
function chanceOfWholeHour(likeliestStep: number) {
  const odds = (2.4 * likeliestStep) / (100 - likeliestStep)
  return (100 * odds) / (1 + odds)
}

function page(models: ForecastDay, steps: RainStep[]) {
  const forecast = applyNowcast([models], steps, NOW)
  const [shown] = forecast.days
  const outlook = rainOutlook({ steps: forecast.steps, currentRain: { state: 'not-raining' }, now: NOW })!
  return { shown, outlook, hour: (index: number) => shown.hours[index] }
}

describe('applyNowcast', () => {
  it('shows rain only the radar sees in the hour the sentence names', () => {
    const { outlook, hour, shown } = page(day(9, 0), nowcast(RAIN_FROM_NINE))
    expect(outlook.text).toMatch(/^Kolem 9:00 začne/)
    expect(hour(1).rain).toBe('wet')
    expect(hour(1).precipProb).toBeCloseTo(chanceOfWholeHour(90))
    expect(hour(1).precipMm).toBeCloseTo(1.2)
    expect(hourWeatherCode(hour(1))).toBe(61)
    expect(dayOutlook(shown, NOW, ZONE).probability).toBeCloseTo(chanceOfWholeHour(90))
  })

  it('takes rain out of the hours the radar sees dry', () => {
    const { outlook, hour } = page(day(30, 0.5), nowcast(DRY, 0))
    expect(isWetHour(hour(0))).toBe(false)
    expect(isWetHour(hour(1))).toBe(false)
    expect(hour(1).precipMm).toBe(0)
    expect(hour(1).precipProb).toBeCloseTo(chanceOfWholeHour(5))
    expect(isWetHour(hour(3))).toBe(true)
    expect(outlook.text).not.toMatch(/Kolem [89]:/)
  })

  it('marks rain that the sentence only calls possible', () => {
    const { outlook, hour } = page(day(5, 0), nowcast([5, 5, 5, 5, 45, 45, 45, 45, 45, 45, 5, 5]))
    expect(outlook).toMatchObject({ text: 'V příštích dvou hodinách může začít pršet.', unsure: true })
    expect(hour(1).rain).toBe('unsure')
    expect(isWetHour(hour(1))).toBe(true)
  })

  it('speaks of the chance that the strip shows, not of the smaller one of ten minutes', () => {
    const { outlook, shown } = page(day(9, 0), nowcast([5, 5, 5, 5, 5, 5, 14, 5, 5, 5, 5, 5], 0.6))
    const highest = Math.max(...shown.hours.map((hour) => hour.precipProb!))
    expect(highest).toBeCloseTo(chanceOfWholeHour(14))
    expect(highest).toBeGreaterThan(15)
    expect(outlook.text).toMatch(/bez deště/i)
    expect(outlook.text).toMatch(/dopoledne/)
    expect(outlook.text).toMatch(/sprchn|přeháňk|pršet/)
  })

  it('does not call an hour dry that is wet every second time, though none of its steps is', () => {
    // 27 % for the best ten minutes make 47 % for the hour.
    const { outlook, hour } = page(day(9, 0), nowcast([5, 5, 5, 5, 5, 5, 27, 5, 5, 5, 5, 5], 0.6))
    expect(hour(1).precipProb).toBeCloseTo(47, 0)
    expect(hour(1).rain).toBe('unsure')
    expect(outlook).toMatchObject({ text: 'V příštích dvou hodinách může začít pršet.', wet: true, unsure: true })
  })

  it('still tells about the rain after a doubtful hour', () => {
    const models = day(9, 0)
    for (const index of [6, 7]) Object.assign(models.hours[index], { precipMm: 2, precipProb: 80 })
    const { outlook } = page(models, nowcast([5, 5, 5, 5, 5, 5, 27, 5, 5, 5, 5, 5], 0.6))
    expect(outlook.unsure).toBe(false)
    expect(outlook.text).toMatch(/^V příštích dvou hodinách může začít pršet\. /)
    expect(outlook.text).toContain('slabý déšť')
    expect(outlook.text).toContain('14:00 do 16:00')
    expect(outlook.text).toContain('asi 4 mm')
  })

  it('counts only the steps that are left of the hour in progress', () => {
    const passed = nowcast([90, 90, 5, 5, ...Array(8).fill(5)])
    const [shown] = applyNowcast([day(60, 1)], passed, NOW + 21 * MINUTE).days
    // Two steps of 5 % are left; neither the rain before nor the 60 % of the models belong to them.
    expect(shown.hours[0].precipProb).toBeLessThan(10)
    expect(shown.hours[0].rain).toBe('dry')
  })

  it('never makes the day less likely to be wet than one of its hours, nor the sentence drier than the strip', () => {
    for (const model of [0, 9, 30, 60, 95])
      for (const chance of [0, 10, 18, 22, 29, 30, 45, 60, 85, 100])
        for (const from of [0, 1, 3, 4, 9, 11]) {
          const steps = nowcast(Array.from({ length: 12 }, (_, index) => (index >= from ? chance : 3)))
          const { shown, outlook } = page(day(model, model / 100), steps)
          const chances = shown.hours.map((hour) => hour.precipProb!)
          expect(dayOutlook(shown, NOW, ZONE).probability).toBe(Math.max(...chances))
          const wetSoon = shown.hours.slice(0, 2).some((hour) => hour.rain !== 'dry')
          if (wetSoon) expect(outlook.wet, JSON.stringify({ model, chance, from, text: outlook.text })).toBe(true)
        }
  })

  it('keeps the parts of an hour that no step covers, but calls none of them rain to come that is over', () => {
    const { hour, shown } = page(day(50, 3), nowcast(DRY, 0))
    // 8:00-8:20 is over and 10:20-11:00 is past the end of the nowcast.
    expect(hour(0).precipMm).toBe(0)
    expect(dayRainTotal(shown, NOW)!.past).toBeCloseTo(1)
    expect(hour(2).precipMm).toBeCloseTo(2)
    expect(hour(2).precipProb).toBe(50)
  })

  it('carries the change into the total of the day', () => {
    const { shown } = page(day(9, 0), nowcast(RAIN_FROM_NINE))
    expect(shown.precipSum).toBeCloseTo(shown.hours.reduce((sum, hour) => sum + hour.precipMm!, 0))
    expect(dayRainTotal(shown, NOW)!.past).toBeCloseTo(0)
  })

  describe('gives one amount for the same rain', () => {
    /** Rain from `from` on for `mm.length` hours, 90 % likely, with traces around it. */
    function rainDay(from: number, mm: number[], trace = 0) {
      const models = day(5, 0)
      mm.forEach((amount, index) => Object.assign(models.hours[from + index], { precipMm: amount, precipProb: 90 }))
      if (trace) for (const index of [from - 1, from + mm.length]) Object.assign(models.hours[index], { precipMm: trace, precipProb: 12 })
      models.precipSum = models.hours.reduce((sum, hour) => sum + hour.precipMm!, 0)
      return models
    }

    function amounts(models: ForecastDay, steps: RainStep[]) {
      const { shown, outlook } = page(models, steps)
      return { sentence: outlook.text.match(/asi ([\d,]+ mm)/)?.[1], row: formatRainAmount(dayOutlook(shown, NOW, ZONE).amount!), shown }
    }

    it('when the models spread it over ten minutes the radar calls dry', () => {
      // A storm due at 9:00: the steps before it had 2 to 6 % and still 0.4 to 0.95 mm each.
      const steps = nowcast(RAIN_FROM_NINE).map((step, index) => ({ ...step, mm: index < 4 ? 0.7 : 1.5 }))
      const { sentence, row, shown } = amounts(rainDay(0, [4, 9, 9, 3]), steps)
      expect(sentence).toBe(row)
      expect(shown.hours[0]).toMatchObject({ precipMm: 0, rain: 'dry' })
    })

    it('whatever the chances are and wherever the rain begins', () => {
      let compared = 0
      for (const chance of [35, 45, 60, 75, 95])
        for (const from of [1, 2, 4, 6, 9])
          for (const mm of [0.13, 0.7, 2.3])
            for (const trace of [0, 0.15]) {
              const models = rainDay(1, [2, 2, 2, 2, 2].map((amount) => amount * mm), trace)
              const steps = nowcast(Array.from({ length: 12 }, (_, index) => (index >= from ? chance : 4)), mm * 2)
              const { sentence, row } = amounts(models, steps)
              // Little or doubtful rain gets no amount in the sentence.
              if (!sentence) continue
              expect(sentence, JSON.stringify({ chance, from, mm, trace })).toBe(row)
              compared += 1
            }
      expect(compared).toBeGreaterThan(60)
    })

    it('in the opened day too, with the part that is over set apart', () => {
      const { sentence, row, shown } = amounts(rainDay(0, [3, 3, 3]), nowcast(Array(12).fill(90), 3))
      const { total, past } = dayRainTotal(shown, NOW)!
      expect([sentence, formatRainAmount(total - past)]).toEqual([row, row])
      expect(past).toBeCloseTo(1)
    })
  })

  it('leaves an hour alone that the nowcast took from the hourly forecast', () => {
    // Too cold for the radar until 9:00, ten-minute steps after that.
    const cold: RainStep = { time: new Date(NOW), minutes: 40, mm: 0.6, probability: 70, restOfHour: true }
    const models = day(70, 0.9)
    const { shown, hour, outlook } = page(models, [cold, ...nowcast(DRY).slice(4)])
    expect(hour(0)).toBe(models.hours[0])
    expect(hour(1).rain).toBe('dry')
    expect(shown.hours[0].calculations().precipMm.withRadar).toBeUndefined()
    expect(outlook.wet).toBe(true)
  })

  it('names the radar in the calculation and leaves everything else alone', () => {
    const models = day(9, 0)
    const { hour } = page(models, nowcast(RAIN_FROM_NINE))
    expect(hour(1).calculations().precipMm).toMatchObject({ withRadar: true, result: hour(1).precipMm })
    expect(hour(5)).toBe(models.hours[5])
    expect(applyNowcast([models], [], NOW).days).toEqual([models])
  })
})
