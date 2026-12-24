import { expect, it } from 'vitest'
import { echoLogOdds, rainNowcast } from './rainNowcast'
import { joinRainSteps, rainOutlook, type RainStep } from './rainOutlook'

const MINUTE = 60_000
const NOW = Date.parse('2026-06-10T08:22:00+02:00')
const FIRST = Date.parse('2026-06-10T08:00:00+02:00')

/** Radar echo that covers the place from the given minute on, over 24 hours with the given chance in the first three. */
function sentence(arrives: number, chance: number, mm: number) {
  const steps = Array.from({ length: 12 }, (_, step) => {
    const shares = step * 10 >= arrives ? [1, 1, 0.3, 0.8] : [0, 0, 0, 0]
    return { logOdds: echoLogOdds(step, shares), mmPerHour: step * 10 >= arrives ? 5 : 0 }
  })
  const hours: RainStep[] = Array.from({ length: 30 }, (_, hour) => ({
    time: new Date(FIRST + hour * 60 * MINUTE), minutes: 60, mm: hour < 3 ? mm : 0, probability: hour < 3 ? chance : 0,
  }))
  const merged = hours.map((hour) => ({ time: hour.time, precipMm: hour.mm, precipProb: hour.probability }))
  const near = rainNowcast({ observedAt: new Date(NOW - 2 * MINUTE).toISOString(), steps }, merged, NOW)
  return rainOutlook({ steps: joinRainSteps(near, hours), now: NOW })?.text
}

it('names the time radar sees the rain arrive when the models expect it too', () => {
  expect(sentence(40, 85, 1.5)).toMatch(/^Kolem 9:00 začne/)
})

it('does not announce echo the models know nothing about', () => {
  expect(sentence(40, 3, 0)).toBe('Dalších 24 hodin bez deště.')
})

it('says it is raining when radar and models agree on it', () => {
  expect(sentence(0, 90, 2)).toMatch(/^Nejspíš prší/)
})
