import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import ForecastExplorer from '../components/ForecastExplorer'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { applyNowcast } from './nowcastDays'
import { type RainStep, currentWeatherCode, hourWeatherCode, rainOutlook } from './rainOutlook'
import { getWeatherInfo } from './weatherCodes'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const FIRST = Date.parse('2026-06-10T08:00:00+02:00')
const NOW = FIRST + 20 * MINUTE
const ZONE = 'Europe/Prague'
const EMPTY = { method: 'weighted-mean' as const, result: null, inputs: [] }

/** Twelve hours from 8:00 with rain from the given one on; the models call it `weatherCode`. */
function day(mmPerHour: number, weatherCode: number, from = 4, count = 4, temperature = 15): ForecastDay {
  const hours = Array.from({ length: 12 }, (_, index): HourlyPoint => {
    const wet = index >= from && index < from + count
    return {
      key: String(index), dayKey: '2026-06-10', time: new Date(FIRST + index * HOUR), temperature, precipMm: wet ? mmPerHour : 0, precipProb: wet ? 90 : 2,
      weatherCode: wet ? weatherCode : 3, windSpeed: null, windDirection: null, sources: [],
      calculations: () => ({ temperature: EMPTY, precipMm: EMPTY, precipProb: EMPTY, windSpeed: EMPTY, windDirection: EMPTY }),
    }
  })
  return { key: '2026-06-10', date: new Date(FIRST), tempMin: 14, tempMax: 16, precipSum: mmPerHour * count, weatherCode: 3, hours }
}

function words(models: ForecastDay, nowcast: RainStep[] = [], wetHour = 4) {
  const { days, steps } = applyNowcast([models], nowcast, NOW)
  return {
    hour: getWeatherInfo(hourWeatherCode(days[0].hours[wetHour])).label,
    row: renderToString(<ForecastExplorer days={days} now={NOW} timeZone={ZONE} />).replaceAll('<!-- -->', ''),
    sentence: rainOutlook({ steps, currentRain: { state: 'not-raining' }, now: NOW })!.text,
  }
}

describe('the word for rain', () => {
  // 1.8 mm an hour for four hours, 7 mm together, was called "Mrholení".
  it.each([
    { mm: 0.3, hour: 'Mrholení', row: 'Mrholení odpoledne', sentence: 'Mrholení', amount: 'asi 1,2 mm' },
    { mm: 1.8, hour: 'Slabý déšť', row: 'Déšť odpoledne', sentence: 'Slabý déšť', amount: 'asi 7,2 mm' },
    { mm: 3, hour: 'Déšť', row: 'Déšť odpoledne', sentence: 'Déšť', amount: 'asi 12 mm' },
    { mm: 9, hour: 'Silný déšť', row: 'Silný déšť odpoledne', sentence: 'Silný déšť', amount: 'asi 36 mm' },
  ])('follows the amount and not the code of the models at $mm mm/h', ({ mm, hour, row, sentence, amount }) => {
    for (const code of [53, 61, 63]) {
      const shown = words(day(mm, code))
      if (mm < 0.5 && code !== 53) continue
      expect(shown.hour).toBe(hour)
      expect(shown.row).toContain(row)
      expect(shown.sentence.toLowerCase()).toContain(sentence.toLowerCase())
      expect(shown.sentence).toContain('12:00 do 16:00')
      expect(shown.sentence).toContain(amount)
    }
  })

  // In millimetres of water: one of them is about a centimetre of snow.
  it.each([
    { mm: 0.5, hour: 'Slabé sněžení', row: 'Sněžení odpoledne', sentence: 'Slabé sněžení' },
    { mm: 1, hour: 'Sněžení', row: 'Sněžení odpoledne', sentence: 'Sněžení' },
    { mm: 5, hour: 'Silné sněžení', row: 'Silné sněžení odpoledne', sentence: 'Silné sněžení' },
  ])('follows the amount in snow as well, at $mm mm/h', ({ mm, hour, row, sentence }) => {
    // The last two are what models without a snow code of their own send in a frost.
    for (const code of [71, 73, 75, 3, 63]) {
      const shown = words(day(mm, code, 4, 4, -4))
      expect(shown.hour).toBe(hour)
      expect(shown.row).toContain(row)
      expect(shown.sentence.toLowerCase()).toContain(sentence.toLowerCase())
      expect(shown.sentence).toContain('12:00 do 16:00')
    }
  })

  it('is the same in hours the ten-minute forecast has corrected', () => {
    // The models expect drizzle of 0.3 mm from 9:00, radar and models together 1.8 mm.
    const steps = Array.from({ length: 12 }, (_, index) => ({ time: new Date(NOW + index * 10 * MINUTE), minutes: 10, mm: index < 4 ? 0 : 0.3, probability: index < 4 ? 3 : 90 }))
    const shown = words(day(0.3, 53, 1, 4), steps, 1)
    expect(shown.hour).toBe('Slabý déšť')
    expect(shown.row).toMatch(/Déšť (dopoledne|odpoledne|ráno)/)
    expect(shown.sentence).toMatch(/^Kolem 9:00 začne pršet/)
  })

  it('is the same for the current weather', () => {
    const now = (mm: number, code: number, observedMm60: number | null = null) => {
      const { steps } = applyNowcast([day(mm, code, 0, 4)], [], NOW)
      const outlook = rainOutlook({ steps, currentRain: { state: 'raining', observedMm60 }, now: NOW })!
      return [getWeatherInfo(currentWeatherCode({ code, temperature: 15, rainState: 'raining', outlook })).label, outlook.text.split(/[,\u2014]/)[0].trim()]
    }
    expect(now(0.3, 53)).toEqual(['Mrholení', 'Mrholí'])
    expect(now(1.8, 53)).toEqual(['Slabý déšť', 'Prší'])
    expect(now(9, 61)).toEqual(['Silný déšť', 'Prší'])
    expect(now(3, 71)).toEqual(['Sněžení', 'Sněží'])
    // A gauge that measures more than the models expect has the last word.
    expect(now(0.3, 53, 4)).toEqual(['Déšť', 'Prší'])
  })
})
