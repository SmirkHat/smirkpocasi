import { describe, expect, it } from 'vitest'
import type { RainStep } from './rainOutlook'
import { currentWeatherCode, currentWeatherLabel, hourWeatherCode, isWetHour, joinRainSteps, rainOutlook, upcomingHours } from './rainOutlook'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const FIRST = Date.parse('2026-06-10T08:00:00+02:00')
const NOW = FIRST + 20 * MINUTE

type Wet = Record<number, { mm: number; probability?: number | null; weatherCode?: number }>

/** 48 hours from 8:00; `wet` is keyed by hours since then. */
function hours(wet: Wet = {}, { temperature = 15, probability = 5, count = 48 } = {}): RainStep[] {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(FIRST + index * HOUR),
    minutes: 60,
    mm: wet[index]?.mm ?? 0,
    probability: wet[index] ? (wet[index].probability === undefined ? 80 : wet[index].probability) : probability,
    temperature,
    weatherCode: wet[index]?.weatherCode ?? 3,
  }))
}

function spell(from: number, amounts: number[], extra: { probability?: number | null; weatherCode?: number } = {}): Wet {
  return Object.fromEntries(amounts.map((mm, index) => [from + index, { mm, ...extra }]))
}

/** Ten-minute steps from 8:20, given as rates in mm/h. */
function nowcast(rates: number[], probability: number | null = null): RainStep[] {
  return rates.map((rate, index) => ({
    time: new Date(NOW + index * 10 * MINUTE),
    minutes: 10,
    mm: rate / 6,
    probability,
  }))
}

const text = (steps: RainStep[], state?: string, now = NOW) =>
  rainOutlook({ steps, currentRain: state ? { state } : null, now })?.text

describe('isWetHour', () => {
  it('ignores the traces left over from averaging many models', () => {
    expect(isWetHour({ precipMm: 0.06, precipProb: 16 })).toBe(false)
    expect(isWetHour({ precipMm: 0.3, precipProb: 12 })).toBe(false)
    expect(isWetHour({ precipMm: 0.15, precipProb: 40 })).toBe(false)
  })

  it('accepts measurable rain, also when no source gives a probability', () => {
    expect(isWetHour({ precipMm: 0.2, precipProb: 45 })).toBe(true)
    expect(isWetHour({ precipMm: 0.2, precipProb: null })).toBe(true)
  })
})

describe('hourWeatherCode', () => {
  const hour = { temperature: 10 }

  it('shows rain when it is expected although the vote ended on "cloudy"', () => {
    expect(hourWeatherCode({ ...hour, precipMm: 1, precipProb: 80, weatherCode: 3 })).toBe(61)
    expect(hourWeatherCode({ ...hour, precipMm: 4, precipProb: 80, weatherCode: 3 })).toBe(63)
    expect(hourWeatherCode({ precipMm: 1, precipProb: 80, weatherCode: 3, temperature: -2 })).toBe(73)
  })

  it('does not show drizzle for a trace the text calls dry', () => {
    expect(hourWeatherCode({ ...hour, precipMm: 0.05, precipProb: 25, weatherCode: 51 })).toBe(3)
  })

  it('leaves every other code alone', () => {
    expect(hourWeatherCode({ ...hour, precipMm: 4, precipProb: 80, weatherCode: 63 })).toBe(63)
    expect(hourWeatherCode({ ...hour, precipMm: 4, precipProb: 80, weatherCode: 66 })).toBe(66)
    expect(hourWeatherCode({ ...hour, precipMm: 0, precipProb: 5, weatherCode: 1 })).toBe(1)
    expect(hourWeatherCode({ ...hour, precipMm: 0.05, precipProb: 25, weatherCode: 95 })).toBe(95)
    expect(hourWeatherCode({ ...hour, precipMm: null, precipProb: null, weatherCode: 51 })).toBe(51)
  })
})

describe('upcomingHours', () => {
  it('starts with the hour in progress', () => {
    const result = upcomingHours(hours(), NOW + 2 * HOUR)
    expect(result).toHaveLength(24)
    expect(result[0].time.getTime()).toBe(FIRST + 2 * HOUR)
  })
})

describe('joinRainSteps', () => {
  it('replaces the hours a nowcast covers and keeps the rest of a cut hour in proportion', () => {
    const joined = joinRainSteps(nowcast([0, 0, 6, 6, 6, 6, 6]), hours({ 0: { mm: 9 }, 1: { mm: 1.2 }, 2: { mm: 0.5 } }))
    expect(joined).toHaveLength(7 + 47)
    const cut = joined[7]
    expect(cut.time.toISOString()).toBe('2026-06-10T07:30:00.000Z')
    expect(cut.minutes).toBe(30)
    expect(cut.mm).toBeCloseTo(0.6)
    expect(joined[8]).toMatchObject({ minutes: 60, mm: 0.5 })
  })

  it('takes temperature and weather code for the fine steps from the hour they lie in', () => {
    const [first] = joinRainSteps(nowcast([1]), hours({}, { temperature: -3 }))
    expect(first).toMatchObject({ temperature: -3, weatherCode: 3 })
  })

  it('returns the hours untouched when there is no nowcast', () => {
    const hourly = hours()
    expect(joinRainSteps([], hourly)).toBe(hourly)
  })
})

describe('rainOutlook without rain', () => {
  it('says so for the whole day ahead', () => {
    const result = rainOutlook({ steps: hours(), now: NOW })
    expect(result).toMatchObject({ wet: false, unsure: false, nowMmPerHour: null, maybeNow: null })
    expect(result!.text).toMatch(/24 hodin.*bez deště/i)
    // Deterministic across repeated calls
    expect(rainOutlook({ steps: hours(), now: NOW })?.text).toBe(result!.text)
  })

  it('mentions a shower that may come, with day part and without a percentage that only one hour has', () => {
    const outlook = (probability: number, extra = {}) => rainOutlook({ steps: hours({}, { probability, ...extra }), now: NOW })
    expect(outlook(14)).toMatchObject({ wet: false })
    expect(outlook(14)!.text).toMatch(/bez deště/i)
    expect(outlook(15)).toMatchObject({ wet: false })
    expect(outlook(15)!.text).toMatch(/bez deště.*(sprchnout|přeháňk|pršet)/i)
    expect(outlook(39)).toMatchObject({ wet: false })
    expect(outlook(39)!.text).toMatch(/bez deště/i)
    expect(outlook(38, { temperature: -4 })?.text).toMatch(/beze srážek.*(sněžit|přeháňk)/i)
    expect(outlook(38, { count: 4 })?.text).toMatch(/3 hodiny|přeháňk|sprchnout/i)
    // Names the day part of the likeliest hour
    const afternoon = rainOutlook({ steps: hours({ 6: { mm: 0, probability: 25 } }), now: NOW })
    expect(afternoon?.text).toMatch(/odpoledne/i)
  })

  it('expects a shower at no certain time when an hour has an even chance and none has the amount', () => {
    const outlook = (hour: Partial<Wet[number]>, extra = {}) => rainOutlook({ steps: hours({ 6: { mm: 0.1, ...hour } }, extra), now: NOW })
    expect(outlook({ probability: 40 })).toMatchObject({ wet: true, unsure: true, nowMmPerHour: null })
    expect(outlook({ probability: 40 })!.text).toMatch(/24 hodin.*(sprchne|přeháňka)/i)
    expect(outlook({ probability: 45 }, { temperature: -4 })?.text).toMatch(/sněžit/i)
    expect(outlook({ probability: 45 }, { temperature: -4 })?.text).not.toMatch(/deštník/i)
    expect(outlook({ probability: 45, weatherCode: 66 })?.text).toMatch(/mrznoucí déšť/i)
    // The kind comes from the likeliest hour, not from the coldest one.
    expect(outlook({ probability: 45, weatherCode: 51 })?.text).toMatch(/mrholit/i)
    // From 0.2 mm on the hour is named instead.
    expect(outlook({ mm: 0.2, probability: 45 })?.text).toMatch(/slabý déšť.*14:00/i)
  })

  it('does not speak of rain in frost', () => {
    const frost = text(hours({}, { temperature: -4 }))!
    expect(frost).toMatch(/beze srážek/i)
    expect(frost).not.toMatch(/deštník|kapka/i)
  })

  it('does not promise a day when the data ends sooner', () => {
    expect(text(hours({}, { count: 4 }))).toMatch(/3 hodiny.*bez deště/i)
    expect(rainOutlook({ steps: hours({}, { count: 2 }), now: NOW })).toBeNull()
    expect(rainOutlook({ steps: [], now: NOW })).toBeNull()
  })

  it('ignores rain later than 24 hours from now', () => {
    expect(text(hours(spell(30, [3, 3])))).toMatch(/24 hodin.*bez deště/i)
  })
})

describe('rainOutlook with rain ahead', () => {
  it('gives the start, the end and the amount', () => {
    expect(text(hours(spell(6, [1.2, 3, 0.4])))).toMatch(/déšť.*14:00 do 17:00.*asi 4,6 mm/i)
  })

  it('names one hour as a point in time and leaves tiny amounts out', () => {
    const one = text(hours(spell(6, [0.4])))!
    expect(one).toMatch(/slabý déšť.*14:00/i)
    expect(one).not.toMatch(/mm/i)
  })

  it('says "možná" when no hour reaches 40 %', () => {
    expect(text(hours(spell(6, [0.4], { probability: 35 })))).toMatch(/možná|může/i)
    expect(text(hours(spell(6, [0.4], { probability: 35 })))).toMatch(/slabý déšť.*14:00/i)
  })

  it('tells the coming night from tomorrow', () => {
    expect(text(hours(spell(18, [0.3, 0.3])))).toMatch(/slabý déšť.*v noci.*2:00 do 4:00/i)
    expect(text(hours(spell(22, [0.3])))).toMatch(/zítra.*6:00.*slabý déšť|slabý déšť.*zítra.*6:00/i)
  })

  it('names the hours on the clock of the place', () => {
    const outlook = rainOutlook({ steps: hours(spell(6, [0.4])), now: NOW, timeZone: 'Europe/London' })
    expect(outlook?.text).toMatch(/slabý déšť.*13:00/i)
  })

  it('keeps one spell together over a single dry hour, but not over two', () => {
    expect(text(hours(spell(6, [0.4, 0, 0.4])))).toMatch(/slabý déšť.*14:00 do 17:00/i)
    const split = text(hours(spell(6, [0.4, 0, 0, 0.4])))!
    expect(split).toMatch(/slabý déšť.*14:00/i)
    expect(split).not.toMatch(/17:00/)
  })

  it('leaves the end open when the rain outlasts the window', () => {
    const open = text(hours(spell(20, Array(10).fill(3))))!
    expect(open).toMatch(/v noci.*4:00/i)
    expect(open).not.toMatch(/od v noci/i)
    expect(open).toContain('asi 15 mm')
  })

  it('does not hide a much heavier spell behind the first drizzle', () => {
    const both = text(hours({ ...spell(3, [0.3]), ...spell(10, [9, 5]) }))!
    expect(both).toMatch(/slabý déšť.*11:00/i)
    expect(both).toMatch(/18:00.*(liják|prudký déšť|silný déšť)/i)
    expect(both).toContain('asi 14 mm')
  })

  it('summarizes 3+ separate spells and avoids "přes den" at night', () => {
    const dayShowers = text(hours({ ...spell(2, [1]), ...spell(6, [1]), ...spell(10, [1]) }))!
    expect(dayShowers).toMatch(/přeháňk|přeháněk|etapy|občasný déšť/i)
    expect(dayShowers).toContain('10:00')
    expect(dayShowers).toContain('asi 3 mm')

    const nightShowers = text(hours({ ...spell(15, [1]), ...spell(18, [1]), ...spell(21, [1]) }))!
    expect(nightShowers).not.toMatch(/přes den/i)
  })

  it('uses natural grammar for long steady snow and warns for freezing rain', () => {
    const longSnow = text(hours(spell(4, Array(6).fill(1)), { temperature: -4 }))!
    expect(longSnow).toMatch(/sněžení.*12:00.*18:00/i)
    expect(longSnow).not.toMatch(/vytrvalý sněžení|delší déšť|po dešti/i)
  })

  it.each([
    [73, 15, /slabé sněžení/i],
    [66, 0, /mrznoucí déšť.*(náledí|klouz)/i],
    [95, 22, /bouřky/i],
    [3, -3, /slabé sněžení/i],
    [3, 1, /déšť se sněhem/i],
    [53, -6, /slabé sněžení/i],
  ])('names the kind of precipitation for code %i at %i °C', (weatherCode, temperature, expected) => {
    const out = text(hours(spell(6, [0.8], { weatherCode }), { temperature }))!
    expect(out).toMatch(expected)
    expect(out).toContain('14:00')
  })
})

describe('rainOutlook with a short-range source in front', () => {
  it('uses its times for the start and the forecast for the end', () => {
    const steps = joinRainSteps(nowcast([0, 0, 0.8, 1.5, 2, 2]), hours(spell(1, [1, 1])))
    expect(text(steps)).toBe('Kolem 8:40 začne nejspíš pršet, přestat by mělo kolem 11:00.')
  })

  it('calls half an hour or less a short shower', () => {
    expect(text(joinRainSteps(nowcast([0, 0, 0.8, 0.8, 0, 0]), hours()))).toMatch(/^Kolem 8:40 .*(sprchn|přeháňk)/i)
    expect(text(joinRainSteps(nowcast([0, 0, 0.8, 0, 0, 0]), hours({}, { temperature: -3 })))).toMatch(/^Kolem 8:40 .*(sněž|přeháňk)/i)
  })

  it('warns before a downpour', () => {
    const steps = joinRainSteps(nowcast([0, 0, 9, 12, 12, 12]), hours(spell(1, [8, 8], { probability: 55 })))
    expect(text(steps)).toBe('Kolem 8:40 začne nejspíš silně pršet, přestat by mělo kolem 11:00. Spadne asi 21 mm.')
  })

  it('passes the doubt of the source on', () => {
    const steps = joinRainSteps(nowcast([0, 0, 1, 1, 1, 1], 30), hours())
    expect(rainOutlook({ steps, now: NOW })).toMatchObject({ text: 'V příštích dvou hodinách může začít pršet.', wet: true, unsure: true })
    expect(text(joinRainSteps(nowcast([0, 0, 1, 1, 1, 1], 10), hours()))).toMatch(/24 hodin.*bez deště/i)
  })

  it('is as sure of the start as its first hour, not as the best hour after it', () => {
    const later = hours(spell(1, [1, 3, 3], { probability: 95 }))
    const start = (probability: number) => text(joinRainSteps(nowcast([0, 0, ...Array(10).fill(1)], probability), later))
    expect(start(29)).not.toContain('8:40')
    // An unsure start of rain that the hourly forecast is sure about still has an end and an amount.
    const rest = 'pršet, přestat by mělo kolem 12:00. Spadne asi 6,7 mm.'
    expect(start(45)).toBe(`V příštích dvou hodinách může začít ${rest}`)
    expect(start(59)).toBe(`V příštích dvou hodinách může začít ${rest}`)
    expect(start(60)).toBe(`Kolem 8:40 začne nejspíš ${rest}`)
    expect(start(85)).toBe(`Kolem 8:40 začne ${rest}`)
  })

  describe('names a storm', () => {
    const inStormHours = (rate: number, probability: number, storm = { from: 1, hours: 2 }) =>
      joinRainSteps(
        nowcast([0, 0, 0, 0, ...Array(8).fill(rate)], probability),
        hours({
          ...spell(1, [rate, rate, rate, rate], { probability: 90 }),
          ...spell(storm.from, Array(storm.hours).fill(rate), { probability: 90, weatherCode: 95 }),
        }),
      )

    it('by the hour the ten-minute steps lie in, as surely as the rain in it', () => {
      expect(text(inStormHours(6, 95))).toBe('Kolem 9:00 přijde bouřka, skončit by měla kolem 13:00. Spadne asi 24 mm.')
      expect(text(inStormHours(6, 70))).toBe('Kolem 9:00 přijde nejspíš bouřka, skončit by měla kolem 13:00. Spadne asi 24 mm.')
      expect(text(joinRainSteps(nowcast([0, 0, 0, 0, ...Array(8).fill(3)], 40), hours(spell(1, [3], { probability: 30, weatherCode: 95 }))))).toBe(
        'V příštích dvou hodinách může přijít bouřka.',
      )
    })

    it('with the downpour in it', () => {
      expect(text(inStormHours(9, 95))).toMatch(/^Kolem 9:00 přijde bouřka s lijákem, /)
    })

    it('that lasts half an hour or less', () => {
      const steps = joinRainSteps(nowcast([0, 0, 0, 0, 5, 5, 0, 0, 0, 0, 0, 0], 95), hours({ 1: { mm: 2, weatherCode: 95 } }))
      expect(text(steps)).toMatch(/^Kolem 9:00 .*bouřk/i)
    })

    it('but not at the start of rain that it only ends', () => {
      expect(text(inStormHours(6, 95, { from: 4, hours: 1 }))).toBe(
        'Kolem 9:00 začne pršet, přestat by mělo kolem 13:00. Spadne asi 24 mm. Později může přijít i bouřka.',
      )
    })

    it('while it already rains', () => {
      const steps = hours(spell(0, [4, 4], { weatherCode: 95 }))
      expect(text(steps, 'raining')).toMatch(/^Prší, může i hřmět.*10:00.*Ještě spadne asi 8 mm\./)
      const later = hours({ ...spell(0, [1, 1]), ...spell(2, [6], { weatherCode: 95 }) })
      expect(text(later, 'raining')).toMatch(/^Prší.*11:00.*Ještě spadne asi 8 mm\. Později může přijít i bouřka\./)
    })
  })

  it('names no time for an unlikely shower and never calls a shower sure', () => {
    const shower = (probability: number) => rainOutlook({ steps: joinRainSteps(nowcast([0, 0, 1, 1, 0, 0], probability), hours()), now: NOW })
    expect(shower(45)).toMatchObject({ unsure: true })
    expect(shower(45)!.text).toMatch(/^V příštích dvou hodinách .*(sprchn|přeháňk)/i)
    expect(shower(95)).toMatchObject({ unsure: true })
    expect(shower(95)!.text).toMatch(/^Kolem 8:40 .*(sprchn|přeháňk)/i)
  })

  it('rounds the time to ten minutes', () => {
    const at = (minutes: number) => {
      const steps = nowcast([0, 0, ...Array(10).fill(1)], 90).map((step) => ({ ...step, time: new Date(step.time.getTime() + minutes * MINUTE) }))
      return text(joinRainSteps(steps, hours()), undefined, steps[2].time.getTime() - 13 * MINUTE)
    }
    expect(at(4)).toMatch(/^Kolem 8:40 začne/)
    expect(at(8)).toMatch(/^Kolem 8:50 začne/)
  })

  it('goes by the highest chance of an hour that the strip under it shows', () => {
    // Praha on 25 December 2026: 53 % in the strip and 9 % in each of the ten-minute steps.
    const steps = joinRainSteps(nowcast(Array(10).fill(0), 9), hours({ 1: { mm: 0.1, probability: 53 }, 2: { mm: 0.1, probability: 51 } }))
    expect(text(steps)).toMatch(/24 hodin.*(sprchne|přeháňk)/i)
  })

  it('judges the rest of an hour behind the short steps by the limits of an hour', () => {
    // 25 % for a whole hour is worth a mention, 25 % for ten minutes is not.
    const steps = joinRainSteps(nowcast([0, 0, 0, 0, 0], 2), hours(spell(1, [1, 1], { probability: 25 })))
    expect(steps[5]).toMatchObject({ minutes: 50, restOfHour: true })
    expect(text(steps)).toMatch(/možná slabý déšť.*9:00 do 11:00.*asi 1,8 mm/i)
  })

  it('does not warn about a step that has already passed', () => {
    const steps = joinRainSteps(nowcast([2, 0, 0, 0]), hours())
    expect(text(steps, undefined, NOW + 11 * MINUTE)).toMatch(/24 hodin.*bez deště/i)
  })

  it('does not call a single wet step in progress rain when nothing confirms it', () => {
    expect(text(joinRainSteps(nowcast([2, 0, 0, 0]), hours()))).toMatch(/24 hodin.*bez deště/i)
    expect(text(joinRainSteps(nowcast([2, 2, 0, 0]), hours()))).toMatch(/^Nejspíš prší.*8:40\./)
  })
})

describe('the icon next to the sentence', () => {
  const RAIN_CODES = [51, 61, 63, 71, 73, 80]
  const icon = (code: number, steps: RainStep[], state?: string, temperature = 15) => {
    const outlook = rainOutlook({ steps, currentRain: state ? { state } : null, now: NOW })
    return { text: outlook!.text, code: currentWeatherCode({ code, temperature, rainState: state, outlook }) }
  }
  const saysItRains = (sentence: string) => /^(Nejspíš )?(prší|mrholí|sněží|padá)/iu.test(sentence)

  it('is dry while the sentence only announces rain', () => {
    // Praha on 25 December 2026 at 1:18: drizzle in the icon, "Kolem 1:20 začne nejspíš pršet" under it.
    const soon = joinRainSteps(nowcast([0.3, 1, 1, 1, 1, 0], 65).map((step, index) => ({ ...step, probability: index ? 65 : 20 })), hours())
    expect(icon(51, soon, 'unknown')).toEqual({ text: 'Každou chvíli začne nejspíš pršet, přestat by mělo kolem 9:10.', code: 3 })
  })

  it('is wet when the ten minutes ahead say that it rains', () => {
    const wet = joinRainSteps(nowcast([1, 1, 1, 1, 0], 70), hours())
    expect(icon(3, wet, 'unknown')).toMatchObject({ code: 61 })
    expect(icon(3, wet, 'unknown').text).toMatch(/^Nejspíš prší.*9:00\./)
    expect(icon(3, wet, 'unknown', -3).code).toBe(73)
  })

  it('leaves everything measured, and an expected storm, alone', () => {
    expect(icon(61, hours(), 'raining').code).toBe(61)
    expect(icon(3, hours(spell(0, [2, 2])), 'not-raining').code).toBe(3)
    expect(icon(95, hours(), 'unknown').code).toBe(95)
  })

  it('never contradicts the sentence without a measurement', () => {
    for (const code of [0, 3, 45, ...RAIN_CODES])
      for (const probability of [2, 20, 45, 70, 90])
        for (const rate of [0, 0.1, 0.5, 3, 9])
          for (const hour of [0, 0.5, 3])
            for (const steps of [hours(spell(0, [hour, hour], { probability })), joinRainSteps(nowcast(Array(12).fill(rate), probability), hours(spell(0, [hour])))]) {
              const shown = icon(code, steps, 'unknown')
              expect(shown.code! >= 51, JSON.stringify({ code, probability, rate, hour, shown })).toBe(saysItRains(shown.text))
            }
  })
})

describe('rainOutlook while it rains', () => {
  it('takes the end from the finer steps when they turn dry', () => {
    const steps = joinRainSteps(nowcast([2, 1, 1, 0, 0]), hours(spell(0, [1])))
    expect(text(steps, 'raining')).toMatch(/^Prší.*8:50\./)
  })

  it('takes the end from the hourly forecast otherwise', () => {
    const steps = joinRainSteps(nowcast([2, 2, 2, 2]), hours(spell(0, [1, 2, 1])))
    expect(text(steps, 'raining')).toMatch(/^Prší.*11:00.*Ještě spadne asi 4,3 mm\./)
  })

  it('believes the gauge when the forecast knows nothing about the rain', () => {
    expect(text(hours(), 'raining')).toMatch(/^Prší.*(přestat|slábnou|uklidnit|skončí)/i)
  })

  it('admits when no end is in sight, with proper Czech conjugation', () => {
    expect(text(hours(spell(0, Array(30).fill(2))), 'raining')).toMatch(/^Prší.*dalších 24 hodin/i)
    expect(text(hours(spell(0, Array(4).fill(2)), { count: 4 }), 'raining')).toMatch(/další 3 hodiny/i)
  })

  it('is careful with a single unconfirmed gauge', () => {
    expect(text(hours(spell(0, [1])), 'probably-raining')).toMatch(/^Nejspíš prší.*9:00\./)
  })

  it('trusts a confident forecast for this hour unless a gauge is dry', () => {
    const wetNow = spell(0, [3, 3])
    expect(text(hours(wetNow))).toMatch(/^Nejspíš prší.*10:00.*Ještě spadne asi 6 mm\./)
    expect(text(hours(wetNow), 'not-raining')).toMatch(/déšť.*9:00.*asi 3 mm/i)
    expect(text(hours(spell(0, [3, 3], { probability: 35 })))).toMatch(/možná|může/i)
    expect(text(hours(spell(0, [3, 3], { probability: 35 })))).toMatch(/déšť.*9:00.*asi 3 mm/i)
  })

  it('names what falls without calling snow rain', () => {
    const snow = text(hours(spell(0, [1]), { temperature: -2 }), 'raining')!
    expect(snow).toMatch(/^Sněží.*9:00\./)
    expect(snow).not.toMatch(/po dešti/i)
    expect(text(hours(spell(0, [1], { weatherCode: 66 }), { temperature: 0 }), 'raining')).toMatch(/^Padá mrznoucí déšť.*9:00/)
  })
})

describe('a wet radar picture that nothing confirms', () => {
  const outlook = (steps: RainStep[], state: string) => rainOutlook({ steps, currentRain: { state }, now: NOW })!

  it('does not turn it into a dry day or a later start', () => {
    // Tišnov, 24 December 2026, 19:40: raining under "Dalších 24 hodin nejspíš bez deště".
    const dryGuess = outlook(hours({}, { probability: 39 }), 'maybe-raining')
    expect(dryGuess).toMatchObject({ wet: true, unsure: true, nowMmPerHour: null, maybeNow: 'prší' })
    expect(dryGuess.text).toMatch(/^Právě teď možná prší.*(přestat|slábnou|uklidnit|skončí)/i)
    expect(outlook(hours(spell(1, [1, 1])), 'maybe-raining').text).toMatch(/^Právě teď možná prší.*11:00\./)
    expect(outlook(hours({}, { temperature: -3 }), 'maybe-raining').text).toMatch(/^Právě teď možná sněží/i)
  })

  it('says more when the ten-minute steps are sure', () => {
    expect(outlook(joinRainSteps(nowcast([1, 1, 1, 1], 70), hours()), 'maybe-raining').text).toMatch(/^Nejspíš prší/)
  })

  it('doubts a dry picture when the ten minutes in progress are likely to be wet', () => {
    const steps = (probability: number) => joinRainSteps(nowcast([1, 1, 1, 1, 1, 1], probability), hours())
    expect(outlook(steps(45), 'not-raining').text).toMatch(/^Právě teď možná prší/)
    expect(outlook(steps(44), 'not-raining').text).toBe('Každou chvíli může začít pršet.')
  })

  it('keeps the icon dry and lets its text admit the doubt', () => {
    const doubt = outlook(hours(), 'maybe-raining')
    const code = currentWeatherCode({ code: 61, temperature: 15, rainState: 'maybe-raining', outlook: doubt })
    expect(code).toBe(3)
    expect(currentWeatherLabel('Zataženo', code, doubt)).toBe('Zataženo, možná prší')
    expect(currentWeatherLabel('Zataženo', code, outlook(hours(), 'not-raining'))).toBe('Zataženo')
    expect(currentWeatherLabel('Bouřka', 95, doubt)).toBe('Bouřka')
  })
})
