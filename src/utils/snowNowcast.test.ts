import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import NowcastBar from '../components/NowcastBar'
import { dayOutlook } from './dayOutlook'
import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { applyNowcast } from './nowcastDays'
import { echoLogOdds, rainNowcast } from './rainNowcast'
import { currentWeatherCode, hourlyRainSteps, isWetHour, joinRainSteps, rainOutlook } from './rainOutlook'

const HOUR = 3_600_000
/** 11:20 in Praha. */
const NOW = Date.parse('2026-12-25T10:20:00Z')
const FIRST = NOW - 20 * 60_000

const NO_ECHO = [0, 0, 0, 0]
const ECHO = [1, 1, 0.2, 0.8]

/** Precipitation of 1 mm an hour with a chance of 95 % for six hours, at the given temperatures; the last one stays. */
function page(temperatures: number[], echo: number[]) {
  const hours = Array.from({ length: 30 }, (_, index) => {
    const temperature = temperatures[Math.min(index, temperatures.length - 1)]
    const wet = index < 6
    return { time: new Date(FIRST + index * HOUR), precipMm: wet ? 1 : 0, precipProb: wet ? 95 : 2, temperature, weatherCode: !wet ? 3 : temperature > 2 ? 61 : 73 }
  }) as HourlyPoint[]
  const radar = { observedAt: new Date(NOW).toISOString(), steps: Array.from({ length: 12 }, (_, step) => ({ logOdds: echoLogOdds(step, echo), mmPerHour: echo[1] * 2 })) }
  const near = rainNowcast(radar, hours, NOW)
  const steps = joinRainSteps(near, hourlyRainSteps(hours))
  const outlook = rainOutlook({ steps, currentRain: { state: 'unknown' }, now: NOW })!
  const icon = currentWeatherCode({ code: hours[0].weatherCode, temperature: temperatures[0], rainState: 'unknown', outlook })
  return { near, steps, text: outlook.text, icon, bars: near.filter((step) => !step.restOfHour).length }
}

describe('the ten-minute forecast in the cold', () => {
  it('leaves snow the radar does not see to the hourly forecast', () => {
    // The blend said "Kolem 12:50 možná začne sněžit" under an overcast icon.
    expect(page([-3], NO_ECHO)).toMatchObject({ icon: 73, bars: 0 })
    expect(page([-3], NO_ECHO).text).toMatch(/^Nejspíš sněží.*17:00/)
    expect(page([-3], NO_ECHO).text).not.toMatch(/po dešti/i)
    expect(page([-3], ECHO).text).toBe(page([-3], NO_ECHO).text)
  })

  it('counts exactly 2 °C as cold and 2.1 °C as warm', () => {
    expect(page([2], NO_ECHO)).toMatchObject({ near: [], icon: 73 })
    expect(page([2.1], NO_ECHO)).toMatchObject({ bars: 12, icon: 3 })
  })

  it('goes on as one spell when rain turns to snow', () => {
    const shown = page([4, 1, -1], ECHO)
    expect(shown.bars).toBe(4)
    expect(shown.text).toMatch(/^Nejspíš prší.*17:00\./)
    // A dry radar keeps its say in the warm hour, and the cold one starts by the hourly forecast.
    const cold = page([4, 1, -1], NO_ECHO)
    expect(cold.icon).toBe(3)
    expect(cold.text).toMatch(/sněžení.*12:00.*17:00/i)
    expect(cold.text).not.toMatch(/vytrvalý sněžení/i)
  })

  it('hands over from the forecast to the radar when snow turns to rain', () => {
    const shown = page([1, 4, 4], ECHO)
    expect(shown.near[0]).toMatchObject({ time: new Date(NOW), minutes: 40, restOfHour: true, probability: 95 })
    expect(shown.near[0].mm).toBeCloseTo(40 / 60)
    expect(shown.bars).toBe(8)
    expect(shown.text).toMatch(/^Nejspíš sněží.*17:00/)
    expect(shown.text).not.toMatch(/po dešti/i)
  })

  it('changes the source once at most and never leaves a gap', () => {
    const temperatures = [-3, 1.9, 2, 2.1, 5]
    for (const first of temperatures)
      for (const second of temperatures)
        for (const third of temperatures)
          for (const echo of [NO_ECHO, ECHO]) {
            const { steps, near } = page([first, second, third], echo)
            const label = JSON.stringify({ first, second, third, echo })
            const isRadar = steps.map((step) => near.includes(step as never) || (step.minutes === 10 && !step.restOfHour))
            expect(isRadar.filter((value, index) => index > 0 && value !== isRadar[index - 1]).length, label).toBeLessThanOrEqual(2)
            steps.slice(1).forEach((step, index) => expect(step.time.getTime(), label).toBe(steps[index].time.getTime() + steps[index].minutes * 60_000))
            for (const step of near.filter((item) => !item.restOfHour)) {
              const hour = [first, second, third][Math.floor((step.time.getTime() + 5 * 60_000 - FIRST) / HOUR)]
              expect(hour, label).toBeGreaterThan(2)
            }
          }
  })
})

/** The page as HomePage builds it, five minutes past a full ten so that a step reaches over the full hour. */
function wholePage(temperatures: number[], echo: number[], mm = 1, chance = 95) {
  const now = FIRST + 36 * 60_000
  const hours = Array.from({ length: 13 }, (_, index) => ({
    key: String(index), dayKey: '2026-12-25', time: new Date(FIRST + index * HOUR), precipMm: mm, precipProb: chance,
    temperature: temperatures[Math.min(index, temperatures.length - 1)], weatherCode: 73, windSpeed: null, windDirection: null, sources: [], calculations: () => null as never,
  })) as HourlyPoint[]
  const day: ForecastDay = { key: '2026-12-25', date: new Date(FIRST), tempMin: -3, tempMax: 5, precipSum: mm * 13, weatherCode: 73, hours }
  const radar = { observedAt: new Date(FIRST + 35 * 60_000).toISOString(), steps: Array.from({ length: 12 }, (_, step) => ({ logOdds: echoLogOdds(step, echo), mmPerHour: echo[1] * 2 })) }
  const nowcast = rainNowcast(radar, hours, now)
  const shown = applyNowcast([day], nowcast, now)
  const bars = renderToString(createElement(NowcastBar, { steps: nowcast, source: '', now, isRaining: true }))
  return { hours, day, shown: shown.days[0], steps: shown.steps, bars, outlook: rainOutlook({ steps: shown.steps, now }), row: dayOutlook(shown.days[0], now, 'Europe/Prague'), now }
}

describe('the cold on every part of the page', () => {
  it.each([NO_ECHO, ECHO])('leaves the strip, the row, the bars and the sentence to the hourly forecast', (...echo) => {
    for (const temperature of [-3, 2]) {
      const { shown, day, steps, bars, outlook, row, now } = wholePage([temperature], echo)
      expect(shown.hours).toEqual(day.hours)
      expect(shown.precipSum).toBe(day.precipSum)
      expect(steps).toEqual(hourlyRainSteps(day.hours))
      expect(bars).toBe('')
      expect(row).toEqual(dayOutlook(day, now, 'Europe/Prague'))
      expect(outlook!.text).toMatch(/^Nejspíš sněží/)
    }
  })

  it('leaves every cold hour alone when only some are cold, whatever the radar shows', () => {
    const temperatures = [-3, 2, 2.1, 5]
    for (const first of temperatures)
      for (const second of temperatures)
        for (const third of temperatures)
          for (const echo of [NO_ECHO, ECHO])
            for (const [mm, chance] of [[1, 95], [0.3, 25], [0, 2]]) {
              const { shown, hours, steps, outlook, row } = wholePage([first, second, third], echo, mm, chance)
              const label = JSON.stringify({ first, second, third, echo, mm, chance, text: outlook!.text })
              shown.hours.forEach((hour, index) => {
                if (hour.temperature! <= 2) expect(hour, label).toBe(hours[index])
              })
              // The sentence hears of a cold hour only what the strip shows for it.
              for (const step of steps) {
                const hour = hours.find(({ time }) => time <= step.time && step.time.getTime() < time.getTime() + HOUR)!
                if (hour.temperature! <= 2) expect(step.probability, label).toBe(hour.precipProb)
              }
              expect(row.probability, label).toBe(Math.max(...shown.hours.map((hour) => hour.precipProb!)))
              if (shown.hours.slice(1, 3).some((hour) => isWetHour(hour))) expect(outlook!.wet, label).toBe(true)
            }
  })
})
