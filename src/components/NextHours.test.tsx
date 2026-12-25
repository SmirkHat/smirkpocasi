import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HourlyPoint } from '../utils/hourlyForecast'
import NextHours from './NextHours'

const HOUR = 3_600_000
const FIRST = Date.parse('2026-06-10T08:00:00+02:00')
const EMPTY = { method: 'weighted-mean' as const, result: null, inputs: [] }

function strip(rainAt: number | null, temperature = (_index: number): number | null => 15, sun = { sunrise: 5 * 60, sunset: 21 * 60 + 15 }) {
  const hours = Array.from({ length: 24 }, (_, index): HourlyPoint => ({
    key: String(index), dayKey: index < 16 ? 'today' : 'tomorrow', time: new Date(FIRST + index * HOUR), temperature: temperature(index),
    precipMm: index === rainAt ? 2 : 0, precipProb: index === rainAt ? 80 : 3, weatherCode: 3, windSpeed: 5, windDirection: 0, sources: [],
    calculations: () => ({ temperature: EMPTY, precipMm: EMPTY, precipProb: EMPTY, windSpeed: EMPTY, windDirection: EMPTY }),
  }))
  return renderToStaticMarkup(<NextHours hours={hours} now={FIRST + HOUR / 3} {...sun} />)
}

/** Hours whose label shows at each width, by the classes of the row with the times. */
function labelled(markup: string) {
  const times = [...markup.matchAll(/<span class="absolute -translate-x-1\/2 whitespace-nowrap([^"]*)"[^>]*>(\d+):00<\/span>/g)]
  return {
    phone: times.filter(([, classes]) => !/ hidden/.test(classes)).map(([, , hour]) => Number(hour)),
    tablet: times.filter(([, classes]) => classes.includes('@min-[560px]:block')).map(([, , hour]) => Number(hour)),
  }
}

describe('the strip of the next hours', () => {
  it('labels the wettest hour at every width', () => {
    for (let index = 1; index < 23; index += 1) {
      const { phone, tablet } = labelled(strip(index))
      expect(phone, `rain ${index} h ahead`).toContain((8 + index) % 24)
      expect(tablet, `rain ${index} h ahead`).toContain((8 + index) % 24)
      expect(phone.length).toBeGreaterThanOrEqual(7)
    }
    expect(labelled(strip(null)).phone).toEqual([9, 12, 15, 18, 21, 0, 3, 6])
  })

  it('names only chances worth a look', () => {
    expect(strip(null)).not.toMatch(/>3\u202f%</)
    expect(strip(5)).toContain('80\u202f%')
    // The slider still reads the small ones out.
    expect(strip(null)).toContain('srážky 3 %')
  })

  it('darkens the strip from sunset to sunrise, also when the sun sets around midnight', () => {
    // The strip starts at 8:00. The middle of each edge of the dark part, in hours from there.
    const darkness = (sunrise: number, sunset: number) => {
      const markup = strip(null, undefined, { sunrise, sunset })
      const [from, darkFrom, darkTo, to] = [...(markup.match(/linear-gradient\(90deg[^"]*/)?.[0] ?? '').matchAll(/ (-?[\d.]+)%/g)].map(([, percent]) => (Number(percent) / 100) * 24)
      return [(from + darkFrom) / 2, (darkTo + to) / 2].map((hours) => Number(hours.toFixed(1)))
    }
    expect(darkness(5 * 60, 21 * 60 + 15)).toEqual([13.3, 21])
    expect(darkness(177, 1442)).toEqual([16, 18.9])
    expect(darkness(180, 23 * 60 + 36)).toEqual([15.6, 19])
    expect(strip(null, undefined, { sunrise: 0, sunset: 1440 })).not.toContain('linear-gradient(90deg')
    expect(darkness(0, 0)[0]).toBeLessThan(0)
  })

  it('draws a line without a gap in time, a flat one and one with a missing hour', () => {
    for (const temperature of [() => 15, (index: number) => index - 12, (index: number) => (index === 7 ? null : index)]) {
      expect(strip(3, temperature)).not.toMatch(/NaN|undefined/)
    }
    expect(strip(null, (index) => index - 12)).toContain('>0°<')
  })
})
