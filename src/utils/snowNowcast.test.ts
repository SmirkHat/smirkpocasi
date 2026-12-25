import { describe, expect, it } from 'vitest'
import type { HourlyPoint } from './hourlyForecast'
import { echoLogOdds, rainNowcast } from './rainNowcast'
import { currentWeatherCode, hourlyRainSteps, joinRainSteps, rainOutlook } from './rainOutlook'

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
    expect(page([-3], NO_ECHO)).toMatchObject({ text: 'Nejspíš sněží, přestat by mělo kolem 17:00.', icon: 73, bars: 0 })
    expect(page([-3], ECHO).text).toBe(page([-3], NO_ECHO).text)
  })

  it('counts exactly 2 °C as cold and 2.1 °C as warm', () => {
    expect(page([2], NO_ECHO)).toMatchObject({ near: [], icon: 73 })
    expect(page([2.1], NO_ECHO)).toMatchObject({ bars: 12, icon: 3 })
  })

  it('goes on as one spell when rain turns to snow', () => {
    const shown = page([4, 1, -1], ECHO)
    expect(shown.bars).toBe(4)
    expect(shown.text).toMatch(/^Nejspíš prší, přestat by mělo kolem 17:00\./)
    // A dry radar keeps its say in the warm hour, and the cold one starts by the hourly forecast.
    expect(page([4, 1, -1], NO_ECHO)).toMatchObject({ icon: 3, text: 'Slabé sněžení zhruba od 12:00 do 17:00.' })
  })

  it('hands over from the forecast to the radar when snow turns to rain', () => {
    const shown = page([1, 4, 4], ECHO)
    expect(shown.near[0]).toMatchObject({ time: new Date(NOW), minutes: 40, restOfHour: true, probability: 95 })
    expect(shown.near[0].mm).toBeCloseTo(40 / 60)
    expect(shown.bars).toBe(8)
    expect(shown.text).toMatch(/^Nejspíš sněží, přestat by mělo kolem 17:00\./)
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
