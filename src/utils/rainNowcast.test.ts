import { describe, expect, it } from 'vitest'
import { chanceOverSteps, echoLogOdds, rainNowcast } from './rainNowcast'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const OBSERVED = Date.parse('2026-06-10T08:20:00+02:00')
const NOW = OBSERVED + 3 * MINUTE
const DRY = [0, 0, 0, 0]
const RAIN = [1, 1, 0.2, 0.8]

function hours(amounts: number[], chances: (number | null)[]) {
  return amounts.map((precipMm, index) => ({
    time: new Date(Date.parse('2026-06-10T08:00:00+02:00') + index * HOUR),
    precipMm,
    precipProb: chances[index],
  }))
}

function radar(shares: number[][], mmPerHour = 0) {
  return {
    observedAt: new Date(OBSERVED).toISOString(),
    steps: shares.map((share, step) => ({ logOdds: echoLogOdds(step, share), mmPerHour: share === DRY ? 0 : mmPerHour })),
  }
}

const twelve = (share: number[]) => Array(12).fill(share)

describe('rainNowcast', () => {
  it('starts at the radar picture and goes on in ten-minute steps for two hours', () => {
    const steps = rainNowcast(radar(twelve(DRY)), hours([0, 0, 0], [5, 5, 5]), NOW)
    expect(steps).toHaveLength(12)
    expect(steps[0].time.getTime()).toBe(OBSERVED)
    expect(steps[11].time.getTime()).toBe(OBSERVED + 110 * MINUTE)
    expect(Math.max(...steps.map((step) => step.probability))).toBeLessThan(1)
  })

  it('is sure only when radar and models agree', () => {
    const at = (share: number[], mm: number, chance: number) =>
      rainNowcast(radar(twelve(share), 4), hours([mm, mm, mm], [chance, chance, chance]), NOW).map((step) => step.probability)
    expect(at(RAIN, 1, 90)[0]).toBeGreaterThan(85)
    // Measured with OPERA radar: with echo all around and models under 10 %, it rained in 11 to 22 % of the first half
    // hours. Half of the known gap between OPERA and ČHMÚ's pictures comes on top.
    expect(at(RAIN, 0, 5)[0]).toBeGreaterThan(17)
    expect(at(RAIN, 0, 5)[0]).toBeLessThan(32)
    expect(at(DRY, 1, 90)[0]).toBeLessThan(5)
  })

  it('adds what ČHMÚ pictures lack against the radar the weights were fitted on', () => {
    // 22 % by the weights alone. On ČHMÚ's pictures it rained in 33 to 42 % of such steps.
    const steps = [{ logOdds: Math.log(22 / 78), mmPerHour: 0 }]
    const [{ probability }] = rainNowcast({ observedAt: new Date(OBSERVED).toISOString(), steps }, hours([0], [0]), NOW)
    expect(probability).toBeCloseTo(31.7, 1)
  })

  it('listens to radar at first and more to the models later', () => {
    const chance = (share: number[]) => rainNowcast(radar(twelve(share), 4), hours([1, 1, 1], [80, 80, 80]), NOW).map((step) => step.probability)
    const gain = chance(RAIN).map((value, step) => value - chance(DRY)[step])
    expect(gain[0]).toBeGreaterThan(gain[11] + 10)
  })

  it('reads the hour each step falls into', () => {
    const steps = rainNowcast(radar(twelve(DRY)), hours([0, 2, 0], [0, 90, 0]), NOW)
    expect(steps.map((step) => step.probability > 5)).toEqual([...Array(4).fill(false), ...Array(6).fill(true), false, false])
    expect(steps[4].time.toISOString()).toBe('2026-06-10T07:00:00.000Z')
  })

  it('turns radar rates, which are far too high, into amounts a gauge would collect', () => {
    const [first, , , fourth] = rainNowcast(radar(twelve(RAIN), 6), hours([1.2, 1.2, 1.2], [90, 90, 90]), NOW)
    expect(first.mm * 6).toBeCloseTo(0.32 * 6 + 0.3 * 1.2)
    expect(fourth.mm * 6).toBeCloseTo(0.12 * 6 + 0.71 * 1.2)
  })

  it('ends where the radar or the forecast ends', () => {
    expect(rainNowcast(radar(Array(5).fill(RAIN)), hours([0, 0, 0], [5, 5, 5]), NOW)).toHaveLength(5)
    expect(rainNowcast(radar(twelve(RAIN)), hours([0, 0], [5, null]), NOW)).toHaveLength(4)
    expect(rainNowcast(radar(twelve(RAIN)), [], NOW)).toEqual([])
  })

  it('starts with the first hour it knows, so midnight does not switch it off', () => {
    const fromNine = hours([0, 0, 0], [5, 5, 5]).slice(1)
    const steps = rainNowcast(radar(twelve(RAIN)), fromNine, NOW)
    expect(steps).toHaveLength(8)
    expect(steps[0].time).toEqual(fromNine[0].time)
  })

  it('gives way to the hourly forecast without a fresh picture', () => {
    const forecast = hours([0, 0, 0], [5, 5, 5])
    expect(rainNowcast(null, forecast, NOW)).toEqual([])
    expect(rainNowcast(undefined, forecast, NOW)).toEqual([])
    expect(rainNowcast(radar(twelve(RAIN)), forecast, OBSERVED + 26 * MINUTE)).toEqual([])
  })
})

describe('chanceOverSteps', () => {
  const steps = (...probabilities: (number | null)[]) => probabilities.map((probability) => ({ probability }))

  it('gives a whole hour the chance that gauges confirmed, not that of its best ten minutes', () => {
    // Measured for whole hours by their highest step: 22 % -> 43 %, 37 % -> 59 %, 52 % -> 71 %, 71 % -> 83 %.
    for (const [highest, measured] of [[22, 43], [37, 59], [52, 71], [71, 83]]) {
      expect(Math.abs(chanceOverSteps(steps(5, 10, highest, 10, 5, 0)) - measured)).toBeLessThan(4)
    }
  })

  it('rises with the number of steps left in the hour', () => {
    const chances = [1, 2, 3, 4, 5, 6].map((count) => chanceOverSteps(steps(...Array(count).fill(40))))
    expect(chances).toEqual([...chances].sort((a, b) => a - b))
    expect(chances[0]).toBeLessThan(40)
    expect(chances[1]).toBeCloseTo(41, 0)
    expect(chances[5]).toBeCloseTo(61.5, 1)
  })

  it('keeps certainty either way and reads a missing chance as none', () => {
    expect(chanceOverSteps(steps(0, 0, 0))).toBe(0)
    expect(chanceOverSteps(steps(100, 100))).toBe(100)
    expect(chanceOverSteps(steps(null, 30, null))).toBe(chanceOverSteps(steps(0, 30, 0)))
    expect(chanceOverSteps([])).toBe(0)
  })
})
