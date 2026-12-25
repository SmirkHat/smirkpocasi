import { describe, expect, it } from 'vitest'
import { buildMergedForecastDays } from './hourlyForecast'
import { ROBUST_FIELD, robustAggregate, robustAggregateDetails, robustMean, weightedCircularMean, weightedMean } from './robustAggregate'

function series(id: string, values: Record<string, number>, weight = 1) {
  const data = { time: ['2026-10-30T12:00'], ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, [value]])) }
  return { id, name: id.toUpperCase(), weight, kind: 'openmeteo', data }
}

function firstHour(forecastSeries: ReturnType<typeof series>[]) {
  const { days } = buildMergedForecastDays({ forecastSeries })
  return days[0].hours[0]
}

describe('robustAggregateDetails', () => {
  const entries = [10, 11, 12, 11, 40].map((value, index) => ({ value, weight: 1, id: index }))

  it('gives the same answer as the plain consensus', () => {
    const options = { tolerance: 4, limits: [-70, 60] as [number, number] }
    expect(robustAggregateDetails(entries, options).value).toBe(robustAggregate(entries, options))
    expect(robustAggregateDetails(entries, { ...options, mean: true }).value).toBe(
      robustAggregate(entries, { ...options, mean: true }),
    )
  })

  it('names what it left out and why', () => {
    const details = robustAggregateDetails([...entries, { value: 500, weight: 1, id: 5 }], {
      tolerance: 4,
      limits: [-70, 60],
    })
    expect(details.kept.map((entry) => entry.value)).toEqual([10, 11, 12, 11])
    expect(details.rejected).toEqual([
      { entry: expect.objectContaining({ value: 500 }), reason: 'invalid' },
      { entry: expect.objectContaining({ value: 40 }), reason: 'outlier' },
    ])
  })
})

describe('a model past the end of its range', () => {
  const series = (id: string, temperature: (number | null)[], precipitation: (number | null)[], code: (number | null)[]) => ({
    id,
    name: id,
    weight: 1,
    kind: 'openmeteo',
    data: {
      time: ['2026-07-15T12:00', '2026-07-15T13:00'],
      temperature_2m: temperature,
      precipitation,
      precipitation_probability: precipitation.map((value) => (value === null ? null : 80)),
      wind_speed_10m: temperature.map((value) => (value === null ? null : 10)),
      weather_code: code,
    },
  })

  it('adds nothing to the merged hour, instead of 0 °C and no rain', () => {
    const { days } = buildMergedForecastDays({
      forecastSeries: [series('long', [30, 30], [2, 2], [61, 61]), series('short', [30, null], [2, null], [61, null])],
    })
    expect(days[0].hours[1]).toMatchObject({ temperature: 30, precipMm: 2, precipProb: 80, windSpeed: 10, weatherCode: 61 })
  })
})

describe('frost', () => {
  it('survives the merge of several sources', () => {
    const hour = firstHour([series('a', { temperature_2m: -8 }), series('b', { temperature_2m: -6 })])
    expect(hour.temperature).toBeCloseTo(-7)
    expect(hour.calculations().temperature.result).toBeCloseTo(-7)
  })
})

describe('daily minimum and maximum', () => {
  const day = (...temperatures: number[]) => {
    const data = {
      time: temperatures.map((_, hour) => `2026-07-15T${String(hour).padStart(2, '0')}:00`),
      temperature_2m: temperatures,
    }
    return buildMergedForecastDays({ forecastSeries: [{ id: 'a', name: 'a', weight: 1, kind: 'openmeteo', data }] }).days[0]
  }

  it('reach further than the hourly curve, in proportion to the range of the day', () => {
    expect(day(10, 15, 20)).toMatchObject({ tempMin: 9.2, tempMax: 20.8 })
    expect(day(5, 5, 5)).toMatchObject({ tempMin: 5, tempMax: 5 })
  })

  it('leave the hours themselves alone', () => {
    expect(day(10, 15, 20).hours.map((hour) => hour.temperature)).toEqual([10, 15, 20])
  })
})

describe('probability of rain', () => {
  const chance = (...values: number[]) =>
    robustAggregate(values.map((value) => ({ value, weight: 1 })), ROBUST_FIELD.precipitationProbability)

  it('comes out lower than sources promise, except for certainty either way', () => {
    expect(chance(50, 50)).toBeCloseTo(28.6, 1)
    expect(chance(90, 90)).toBeCloseTo(78.3, 1)
    expect(chance(0, 0)).toBe(0)
    expect(chance(100, 100)).toBe(100)
  })

  it('stays as it is when only one source gave it', () => {
    expect(chance(50)).toBe(50)
  })
})

describe('a source with its own weight for some fields', () => {
  it('uses it for those fields and keeps the general weight elsewhere', () => {
    const base = series('icon_d2', { temperature_2m: 10, precipitation: 1, wind_speed_10m: 10 }, 5)
    const weighted = { ...base, fieldWeights: { temperature: 15, precipitation: 15 } }
    const { temperature, precipMm, windSpeed } = firstHour([weighted]).calculations()
    expect([temperature, precipMm, windSpeed].map((calculation) => calculation.inputs[0].weight)).toEqual([15, 15, 5])
  })
})

describe('what stations measure now', () => {
  const at = '2026-10-30T11:00:00Z'
  const hours = [11, 12, 15, 23]
  const forecastSeries = [
    {
      id: 'model',
      name: 'model',
      weight: 1,
      kind: 'openmeteo',
      data: { time: hours.map((hour) => `2026-10-30T${hour}:00`), temperature_2m: hours.map(() => 10) },
    },
  ]
  const merged = buildMergedForecastDays({ forecastSeries, current: { shift: 1, at } }).days[0].hours

  it('fades out of the forecast within hours and never touches the past', () => {
    const [past, now, inThreeHours, tonight] = merged.map((hour) => hour.temperature as number)
    expect(past).toBe(10)
    expect(now).toBeCloseTo(11)
    expect(inThreeHours).toBeCloseTo(10 + Math.exp(-1))
    expect(tonight).toBeCloseTo(10, 1)
  })

  it('is named in the calculation, which still ends at the plotted number', () => {
    const calculation = merged[1].calculations().temperature
    expect(calculation.observedShift).toBeCloseTo(1)
    expect(calculation.result).toBe(merged[1].temperature)
  })
})

describe('the hour in progress', () => {
  // Brno on 25 December 2026 at 0:52: the hero said 3.7 °C and the strip under it 4.8, 3.7, 3.6.
  const models = { id: 'model', name: 'model', weight: 1, kind: 'openmeteo', data: {
    time: ['2026-12-24T23:00', '2026-12-25T00:00', '2026-12-25T01:00', '2026-12-25T02:00'],
    temperature_2m: [5, 4.8, 4.7, 4.29],
  } }
  const current = { temperature: 3.7, shift: -1.01, at: '2026-12-24T23:52:00Z' }
  const hoursWith = (now?: typeof current) =>
    buildMergedForecastDays({ forecastSeries: [models], current: now }).days.flatMap((day) => day.hours)
  const shown = (hours: ReturnType<typeof hoursWith>) => hours.map((hour) => hour.temperature!.toFixed(1))

  it('shows the current temperature, and the hour before it stays as it was', () => {
    expect(shown(hoursWith())).toEqual(['5.0', '4.8', '4.7', '4.3'])
    expect(shown(hoursWith(current))).toEqual(['5.0', '3.7', '3.7', '3.6'])
  })

  it('shows it without any station as well', () => {
    expect(shown(hoursWith({ ...current, shift: 0 }))).toEqual(['5.0', '3.7', '4.7', '4.3'])
  })

  it('says in the calculation that the number is for this moment', () => {
    const [, now, next] = hoursWith(current).map((hour) => hour.calculations().temperature)
    expect(now).toMatchObject({ result: 3.7, observedShift: -1.01, isCurrent: true })
    expect(next.isCurrent).toBeUndefined()
  })
})

describe('rain in the merged forecast', () => {
  const day = (id: string, precipitation: number[], code: number[], weight = 1) => ({
    id,
    name: id,
    weight,
    kind: 'openmeteo',
    data: {
      time: precipitation.map((_, hour) => `2026-07-15T${String(hour + 8).padStart(2, '0')}:00`),
      temperature_2m: precipitation.map(() => 20),
      precipitation,
      weather_code: code,
    },
  })
  const merge = (...forecastSeries: ReturnType<typeof day>[]) => buildMergedForecastDays({ forecastSeries }).days[0]

  it('calls an hour dry when only a trace is left after averaging', () => {
    const [hour] = merge(day('wet', [0.3], [61]), day('b', [0], [3]), day('c', [0], [3]), day('d', [0], [3])).hours
    expect(hour.precipMm).toBe(0)
    expect(hour.weatherCode).toBe(3)
    expect(hour.calculations().precipMm.result).toBe(0)
  })

  it('does not let drizzle codes for 0.03 mm outvote the sky', () => {
    const { hours } = merge(day('ensemble', [0.03], [51], 5), day('model', [0], [1], 6))
    expect(hours[0].weatherCode).toBe(1)
  })

  it('counts a source that expects drizzle as overcast, not as absent', () => {
    const { hours } = merge(day('ensemble', [0.03], [51], 5), day('model', [0], [1], 2))
    expect(hours[0].weatherCode).toBe(3)
  })

  it('shows overcast, not rain, when every source sends a rain code for nothing', () => {
    expect(merge(day('ensemble', [0.03], [51])).hours[0].weatherCode).toBe(3)
  })

  it('shows rain when the amount is there, with the kind the wet sources agree on', () => {
    const { hours } = merge(day('a', [2], [63]), day('b', [1.5], [63]), day('c', [0], [3], 3))
    expect(hours[0].weatherCode).toBe(63)
  })

  it('marks a day with a few wet hours as rainy, although most hours are dry', () => {
    const rain = [0, 0, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0]
    const codes = rain.map((mm) => (mm > 0 ? 61 : 2))
    expect(merge(day('a', rain, codes)).weatherCode).toBe(61)
    expect(merge(day('a', rain.map((mm) => mm / 5), codes)).weatherCode).toBe(2)
  })
})

describe('hourly calculation audit', () => {
  const forecastSeries = [
    series('a', { temperature_2m: 10, precipitation: 0, wind_speed_10m: 10, wind_direction_10m: 90 }),
    series('b', { temperature_2m: 11, precipitation: 2, wind_speed_10m: 20, wind_direction_10m: 100 }, 2),
    series('c', { temperature_2m: 12, precipitation: 0, wind_speed_10m: 30, wind_direction_10m: 110 }),
    series('d', { temperature_2m: 11, precipitation: 0, wind_speed_10m: 20, wind_direction_10m: 100 }),
    series('e', { temperature_2m: 40, precipitation: 1, wind_speed_10m: 20, wind_direction_10m: 95 }),
  ]

  it('reports exactly the numbers the chart plots', () => {
    const hour = firstHour(forecastSeries)
    const calculations = hour.calculations()
    expect(calculations.temperature.result).toBe(hour.temperature)
    expect(calculations.precipMm.result).toBe(hour.precipMm)
    expect(calculations.windSpeed.result).toBe(hour.windSpeed)
    expect(calculations.windDirection.result).toBe(hour.windDirection)
  })

  it('names the method each field really uses', () => {
    const calculations = firstHour(forecastSeries).calculations()
    expect(calculations.temperature.method).toBe('robust-mean')
    expect(calculations.windSpeed.method).toBe('robust-mean')
    expect(calculations.precipMm.method).toBe('weighted-mean')
    expect(calculations.precipProb.method).toBe('weighted-mean')
    expect(calculations.windDirection.method).toBe('circular-mean')
  })

  it('recomputes the result from the included inputs alone', () => {
    const calculations = firstHour(forecastSeries).calculations()
    const included = (key: keyof typeof calculations) => calculations[key].inputs.filter((input) => input.included)
    expect(calculations.temperature.result).toBeCloseTo(robustMean(included('temperature')) as number)
    expect(calculations.precipMm.result).toBeCloseTo(weightedMean(included('precipMm')) as number)
    expect(calculations.windDirection.result).toBeCloseTo(weightedCircularMean(included('windDirection')) as number)
  })

  it('marks the outlier, and keeps it visible with its reason', () => {
    const calculations = firstHour(forecastSeries).calculations()
    const outlier = calculations.temperature.inputs.find((input) => input.source === 'e')
    expect(outlier).toMatchObject({ value: 40, included: false, exclusionReason: 'outlier' })
    expect(calculations.temperature.inputs.filter((input) => input.included)).toHaveLength(4)
  })

  it('shows wind direction weights scaled by wind speed, as the calculation uses them', () => {
    const calculations = firstHour(forecastSeries).calculations()
    expect(calculations.windDirection.inputs.find((input) => input.source === 'c')?.weight).toBe(30)
    expect(calculations.windDirection.inputs.find((input) => input.source === 'b')?.weight).toBe(40)
  })
})
