import { describe, expect, it } from 'vitest'
import { formatAge, formatRainAmount } from './formatters'

describe('formatAge', () => {
  const at = (minutes: number) => formatAge(minutes * 60_000)

  it('has no number where the noun would not fit it', () => {
    expect([-3, 0, 0.6, 1, 1.4].map(at)).toEqual(Array(5).fill('před chvílí'))
    expect([2, 45, 89].map(at)).toEqual(['před 2 minutami', 'před 45 minutami', 'před 89 minutami'])
    expect([90, 180, 700].map(at)).toEqual(['před 2 hodinami', 'před 3 hodinami', 'před 12 hodinami'])
  })
})

describe('formatRainAmount', () => {
  it('has a decimal only below 10 mm and only when it says something', () => {
    expect([0.4, 1, 1.46, 5.04, 9.94, 9.96, 18.7].map(formatRainAmount)).toEqual([
      '0,4 mm', '1 mm', '1,5 mm', '5 mm', '9,9 mm', '10 mm', '19 mm',
    ])
  })
})
