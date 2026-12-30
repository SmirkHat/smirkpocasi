import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HourlyPoint } from '../utils/hourlyForecast'
import { nightTemperatureColor } from '../utils/temperatureColor'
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
  it('reads the day, condition, precipitation and wind together for a keyboard selection', () => {
    expect(strip(null)).toContain('aria-valuetext="Dnes 8:00, 15°, Zataženo, srážky 3 %, vítr 5 km/h"')
    expect(strip(0)).toContain('2,0 mm (80 %), vítr 5 km/h')
    expect(strip(null, () => null)).toContain('aria-valuetext="Dnes 8:00, zatím bez předpovědi"')
  })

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

  it('darkens the hours between sunset and sunrise, also when the sun sets around midnight', () => {
    const dark = (sunrise: number, sunset: number) => {
      const colors = [...strip(null, undefined, { sunrise, sunset }).matchAll(/background-color:([^"]+)"/g)].map(([, color]) => color)
      expect(colors).toHaveLength(24)
      return colors.flatMap((color, index) => (color === nightTemperatureColor(15) ? [(8 + index) % 24] : []))
    }
    expect(dark(5 * 60, 21 * 60 + 15)).toEqual([21, 22, 23, 0, 1, 2, 3, 4])
    expect(dark(177, 1442)).toEqual([0, 1, 2])
    expect(dark(0, 1440)).toEqual([])
    expect(dark(0, 0)).toHaveLength(24)
  })

  it('draws every hour, on a day without a change and with a missing one too', () => {
    for (const temperature of [() => 15, (index: number) => index - 12, (index: number) => (index === 7 ? null : index)]) {
      expect(strip(3, temperature)).not.toMatch(/NaN|undefined/)
    }
    expect(strip(null, (index) => index - 12)).toContain('>0°<')
    // Nothing is known yet: the hours have their names and nothing is claimed about them.
    expect(strip(null, () => null)).toContain('zatím bez předpovědi')
    expect(strip(null, () => null)).not.toMatch(/NaN|Infinity/)
  })
})
