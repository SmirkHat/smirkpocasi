import { describe, expect, it } from 'vitest'
import { frostHint } from './frostHint'
import { buildMergedForecastDays } from './hourlyForecast'

const timeZone = 'Europe/Prague'
const PRAHA = 50.1
const PLANTS = 'V noci bude při zemi nejspíš mrznout. Citlivým rostlinám pomůže zakrytí.'
const CLEAR = 1, OVERCAST = 3

/** Two days from midnight on; `temperature` is given for hours 0 to 47. */
function hint(date: string, clock: string, temperature: (hour: number) => number, { code = OVERCAST, wind = 5, ...options }: any = {}) {
  const offset = date > '2026-10-25' ? '+01:00' : '+02:00'
  const midnight = Date.parse(`${date}T00:00:00${offset}`)
  const steps = Array.from({ length: 48 }, (_, hour) => ({
    time: new Date(midnight + hour * 3_600_000).toISOString(),
    temperature: temperature(hour),
    precipitation: 0,
    windSpeed: wind,
    weatherCode: typeof code === 'function' ? code(hour) : code,
  }))
  const { days } = buildMergedForecastDays({ forecastSeries: [{ id: 'a', weight: 1, kind: 'steps', data: { steps } }] })
  const today = days.filter((day) => day.key >= date)
  return frostHint({ days: today, now: Date.parse(`${date}T${clock}:00${offset}`), timeZone, latitude: PRAHA, ...options })?.text ?? null
}

/** The lowest temperature comes at 5:00 of the second day. */
const coldNight = (lowest: number) => (hour: number) => (hour === 29 ? lowest : 12)

describe('frost at the ground in the growing season', () => {
  it('comes before the air itself freezes', () => {
    expect(hint('2026-05-11', '10:20', coldNight(3))).toBe(PLANTS)
    expect(hint('2026-05-11', '21:20', coldNight(3))).toBe(PLANTS)
    expect(hint('2026-05-11', '21:20', coldNight(-0.6))).toBe('V noci bude mrznout. Citlivým rostlinám pomůže zakrytí.')
  })

  it('needs a colder night under clouds or in wind than under a clear and calm sky', () => {
    expect(hint('2026-05-11', '21:20', coldNight(3.8), { code: CLEAR })).toBe(PLANTS)
    expect(hint('2026-05-11', '21:20', coldNight(3.8), { code: CLEAR, wind: 14 })).toBeNull()
    expect(hint('2026-05-11', '21:20', coldNight(3.8), { code: OVERCAST })).toBeNull()
    expect(hint('2026-05-11', '21:20', coldNight(4.2), { code: CLEAR })).toBeNull()
  })

  it('looks at the coming night once the last one is ending', () => {
    const lastNight = (hour: number) => (hour <= 8 ? 1 : 12)
    expect(hint('2026-05-11', '02:20', lastNight)).toBe(PLANTS)
    expect(hint('2026-05-11', '06:20', lastNight)).toBeNull()
    expect(hint('2026-05-11', '09:20', lastNight)).toBeNull()
  })

  it('belongs to the growing season of the northern hemisphere', () => {
    expect(hint('2026-04-14', '21:20', coldNight(1))).toBeNull()
    expect(hint('2026-04-15', '21:20', coldNight(1))).toBe(PLANTS)
    expect(hint('2026-10-31', '21:20', coldNight(1))).toBe(PLANTS)
    expect(hint('2026-05-11', '21:20', coldNight(1), { latitude: -34 })).toBeNull()
  })
})

describe('hoarfrost on the car', () => {
  const evening = (options = {}, lowest = 1) => hint('2026-11-20', '18:20', coldNight(lowest), { code: CLEAR, ...options })

  it('needs a cold, mostly clear and calm night', () => {
    expect(evening()).toBe('Ráno bude nejspíš jinovatka. Na oškrábání auta se hodí pár minut navíc.')
    expect(evening({}, 1.2)).toBeNull()
    expect(evening({ wind: 12 })).toBeNull()
    expect(evening({ code: OVERCAST })).toBeNull()
    // 15 hours of night: from 18:00 to 8:00.
    expect(evening({ code: (hour: number) => (hour < 25 ? OVERCAST : CLEAR) })).not.toBeNull()
    expect(evening({ code: (hour: number) => (hour < 26 ? OVERCAST : CLEAR) })).toBeNull()
  })

  it('leaves the word to ČHMÚ when it warns of ice', () => {
    expect(evening({ warnings: [{ event: 'Náledí', headline: 'Náledí' }] })).toBeNull()
    expect(evening({ warnings: [{ event: 'Silná ledovka' }] })).toBeNull()
    expect(evening({ warnings: [{ event: 'Silný vítr', headline: 'Silný vítr' }] })).not.toBeNull()
  })

  it('is told in the evening and in the morning, not around noon', () => {
    const frosty = (hour: number) => (hour % 24 < 9 ? -3 : 4)
    const at = (clock: string) => hint('2026-11-20', clock, frosty, { code: CLEAR })
    expect(at('03:20')).toMatch(/^Ráno bude nejspíš jinovatka/)
    expect(at('06:20')).toMatch(/^Venku je nejspíš jinovatka/)
    expect(at('12:20')).toBeNull()
    expect(at('15:20')).toMatch(/^Ráno bude nejspíš jinovatka/)
  })
})

it('has nothing to say without a forecast', () => {
  expect(frostHint({ days: [], now: Date.parse('2026-05-11T19:00:00Z'), timeZone, latitude: PRAHA })).toBeNull()
})
