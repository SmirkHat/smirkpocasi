import { describe, expect, it } from 'vitest'
import { normalizeOpenMeteo } from '../api/normalizers/openmeteo'
import { PROVIDERS } from '../config/providers'
import { buildCurrentRain, buildPrecipitationGroups, buildResult, type RadarRain } from './consensusCore'

const fresh = new Date().toISOString()

function source(id: string, precipitation: number | null, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: id,
    status: 'ok',
    weight: 1,
    precipitation,
    ...extra,
  }
}

describe('precipitation groups', () => {
  it('combines Open-Meteo models into one group before other forecast APIs', () => {
    const groups = buildPrecipitationGroups([
      source('ecmwf_ifs', 0),
      source('icon_d2', 0),
      source('gfs', 0),
      source('weathercom', 1.2),
    ])

    expect(groups.openMeteo.value).toBe(0)
    expect(groups.otherForecast.value).toBe(1.2)
  })

  it('does not treat null precipitation as zero', () => {
    const groups = buildPrecipitationGroups([source('weatherapi', null)])

    expect(groups.otherForecast.value).toBeNull()
  })
})

describe('current rain', () => {
  it('prioritizes a fresh positive CHMI ten-minute observation', () => {
    const result = buildCurrentRain([
      source('chmi', 0.8, {
        observedAt: fresh,
        precipitationIntervalMinutes: 10,
        distanceKm: 4,
      }),
      source('netatmo', 0, {
        observedAt: fresh,
        precipitationIntervalMinutes: 60,
        distanceKm: 8,
      }),
    ])

    expect(result.state).toBe('raining')
    expect(result.observedMm60).toBeCloseTo(4.8)
    expect(result.evidence).toHaveLength(2)
  })

  it('ignores stale observations instead of declaring dry weather', () => {
    const result = buildCurrentRain([
      source('chmi', 2, {
        observedAt: new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString(),
        precipitationIntervalMinutes: 10,
      }),
    ])

    expect(result.state).toBe('unknown')
    expect(result.evidence).toHaveLength(0)
  })
})

describe('radar and gauges together', () => {
  const NOW = Date.parse('2026-07-12T15:30:00Z')
  const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
  const radar = (raining: boolean, age = 5): RadarRain => ({ observedAt: minutesAgo(age), raining })
  const RAIN = 61
  const CLOUDY = 3

  /** What the page gets: the state its sentence is made of, and the code its icon is made of. */
  function page({
    gauges = [] as number[],
    picture = null as RadarRain | null,
    code = CLOUDY,
    temperature = 15,
    gaugeAge = 20,
    /** What every model says, before the consensus corrects the odds: 50 % becomes 29 %, 70 % becomes 48 %. */
    promised = null as number | null,
  }) {
    const station = (precipitation: number) => ({
      precipitation,
      precipitationIntervalMinutes: 10,
      observedAt: minutesAgo(gaugeAge),
      distanceKm: 4,
      temperature,
    })
    const model = { temperature, humidity: 80, weatherCode: code, precipitationProbability: promised }
    const values: Record<string, unknown> = { icon_d2: model, ecmwf_ifs: model, gfs: model }
    const ids = ['chmi', 'geosphere']
    gauges.forEach((amount, index) => (values[ids[index]] = station(amount)))
    const settled = PROVIDERS.filter((provider) => provider.enabled).map(({ id }) => ({
      status: 'fulfilled',
      value: values[id] ?? { providerStatus: 'not-applicable' },
    }))
    const { currentRain, consensus } = buildResult(settled, NOW, picture)
    return { state: currentRain.state, code: consensus.weatherCode, amount: currentRain.observedMm60 }
  }

  it('believes a wet radar over dry gauges when the models find rain likely', () => {
    expect(page({ gauges: [0, 0], picture: radar(true), promised: 70 })).toMatchObject({ state: 'raining', code: RAIN })
  })

  it('calls it possible rain when nothing but the radar sees it', () => {
    for (const promised of [null, 0, 20, 50]) {
      expect(page({ picture: radar(true), promised })).toMatchObject({ state: 'maybe-raining', code: CLOUDY })
      expect(page({ gauges: [0, 0], picture: radar(true), promised })).toMatchObject({ state: 'maybe-raining', code: CLOUDY })
    }
  })

  it('does not call a place dry while the radar sees rain over a part of its surroundings', () => {
    const partly: RadarRain = { ...radar(false), partly: true }
    expect(page({ gauges: [0, 0], picture: partly, promised: 95 })).toMatchObject({ state: 'maybe-raining', code: CLOUDY })
    expect(page({ picture: partly, temperature: -3, promised: 5 }).state).toBe('unknown')
  })

  it('takes rain in the gauges around as the second witness of the radar', () => {
    expect(page({ picture: { ...radar(true), wetAround: true }, promised: 5 })).toMatchObject({ state: 'raining', code: RAIN })
    expect(page({ picture: { ...radar(false), aloft: true, wetAround: true } }).state).toBe('maybe-raining')
    expect(page({ picture: { ...radar(false), aloft: true } }).state).toBe('not-raining')
    expect(page({ picture: { ...radar(false), wetAround: true } }).state).toBe('not-raining')
  })

  it('reads the chance on the corrected scale, the one on the page', () => {
    expect(page({ picture: radar(true), promised: 62 }).state).toBe('maybe-raining')
    expect(page({ picture: radar(true), promised: 63 }).state).toBe('raining')
  })

  it('believes a wet radar and a wet gauge together, whatever the models say', () => {
    expect(page({ gauges: [0.2], picture: radar(true), promised: 5 })).toMatchObject({ state: 'raining', code: RAIN })
    // The gauge is too old to be a second witness.
    expect(page({ gauges: [0.2], picture: radar(true), promised: 5, gaugeAge: 60 }).state).toBe('maybe-raining')
  })

  it('believes a dry radar over a wet gauge and wet models', () => {
    for (const promised of [null, 5, 50, 95]) {
      expect(page({ gauges: [0.4], picture: radar(false), code: RAIN, promised })).toEqual({ state: 'not-raining', code: CLOUDY, amount: null })
    }
  })

  it('knows nothing without a radar and without gauges', () => {
    expect(page({ code: RAIN })).toMatchObject({ state: 'unknown', code: RAIN })
    expect(page({ code: CLOUDY })).toMatchObject({ state: 'unknown', code: CLOUDY })
  })

  it('needs an amount of rain for a wet icon, not only drizzle codes', () => {
    const drizzle = (precipitation: number) => {
      const model = { temperature: 5, humidity: 90, weatherCode: 51, precipitation, precipitationIntervalMinutes: 60 }
      const values: Record<string, unknown> = { ecmwf_ifs_eps_mean: model, ecmwf_aifs_eps_mean: model, ecmwf_aifs: model }
      const settled = PROVIDERS.filter((provider) => provider.enabled).map(({ id }) => ({
        status: 'fulfilled',
        value: values[id] ?? { providerStatus: 'not-applicable' },
      }))
      return buildResult(settled, NOW).consensus.weatherCode
    }
    expect(drizzle(0.03)).toBe(CLOUDY)
    expect(drizzle(0.4)).toBe(51)
  })

  it('falls back to gauges when the picture is missing or too old', () => {
    for (const picture of [null, radar(false, 21), { observedAt: 'nonsense', raining: false }]) {
      expect(page({ gauges: [0.4], picture })).toMatchObject({ state: 'raining', code: RAIN })
      expect(page({ gauges: [0, 0], picture, code: RAIN })).toMatchObject({ state: 'not-raining', code: CLOUDY })
    }
  })

  it('does not call it dry because of old or single dry gauges', () => {
    expect(page({ gauges: [0], code: RAIN })).toMatchObject({ state: 'unknown', code: RAIN })
    // ČHMÚ counts for 45 minutes, so one of the two is left.
    expect(page({ gauges: [0, 0], code: RAIN, gaugeAge: 60 })).toMatchObject({ state: 'unknown', code: RAIN })
  })

  it('learns nothing in frost from a dry gauge or a dry radar', () => {
    for (const picture of [null, radar(false)]) {
      expect(page({ gauges: [0, 0], picture, code: 73, temperature: -3 })).toMatchObject({ state: 'unknown', code: 73 })
    }
  })

  it('shows snow when the radar sees precipitation in frost', () => {
    expect(page({ gauges: [0, 0], picture: radar(true), temperature: -3, promised: 80 })).toMatchObject({ state: 'raining', code: 71 })
  })

  it('does not suspect snow because of echo that the models know nothing about', () => {
    // 38 % and more is 20 % after the correction of the odds.
    const frost = (promised: number) => page({ picture: radar(true), temperature: -3, code: CLOUDY, promised }).state
    expect([frost(5), frost(37), frost(39), frost(62)]).toEqual(['unknown', 'unknown', 'maybe-raining', 'maybe-raining'])
  })

  it('keeps an expected storm when only old gauges are dry', () => {
    expect(page({ gauges: [0, 0], code: 95 })).toMatchObject({ state: 'unknown', code: 95 })
    expect(page({ gauges: [0, 0], code: 95, picture: radar(false) })).toMatchObject({ state: 'not-raining', code: CLOUDY })
  })

  it('never lets the icon contradict the sentence, in any combination', () => {
    const isWetCode = (code: number) => code >= 51
    for (const picture of [null, radar(true), radar(false), radar(true, 40), radar(false, 40)])
      for (const promised of [null, 5, 30, 62, 63, 95])
        for (const gauges of [[], [0], [0.3], [0, 0], [0, 0.3], [0.3, 0.3]])
          for (const code of [0, CLOUDY, 45, RAIN, 73, 95])
            for (const temperature of [-5, 2, 15])
              for (const gaugeAge of [20, 60]) {
                const shown = page({ gauges, picture, code, temperature, gaugeAge, promised })
                const label = JSON.stringify({ picture, promised, gauges, code, temperature, gaugeAge, shown })
                if (shown.state === 'raining' || shown.state === 'probably-raining') expect(isWetCode(shown.code), label).toBe(true)
                else expect(shown.amount, label).toBeNull()
                if (shown.state === 'not-raining') expect(isWetCode(shown.code), label).toBe(false)
                if (shown.state === 'unknown' || shown.state === 'maybe-raining') expect(shown.code, label).toBe(code)

                const fresh = picture !== null && picture.observedAt === radar(true).observedAt
                if (!fresh) continue
                // ČHMÚ is the first gauge and counts for 45 minutes, the other one for 90.
                const gaugeIsWet = gauges.some((amount, index) => amount > 0 && (index > 0 || gaugeAge <= 45))
                if (picture.raining) expect(shown.state, label).toBe(gaugeIsWet || (promised ?? 0) >= 63 ? 'raining' : temperature <= 2 && (promised ?? 0) < 38 ? 'unknown' : 'maybe-raining')
                else if (temperature > 2) expect(shown.state, label).toBe('not-raining')
              }
  })
})

describe('a wet radar picture around a full hour', () => {
  const at = (clock: string) => Date.parse(`2026-07-12T${clock}:00Z`)

  /** Models that promise `chances` for the hours ending at 13:00, 14:00, 15:00 and so on, under a wet picture. */
  function result(clock: string, chances: number[]) {
    const time = chances.map((_, index) => `2026-07-12T${13 + index}:00`)
    const every = (value: number) => chances.map(() => value)
    const raw = { hourly: { time, temperature_2m: every(15), precipitation: every(0), weather_code: every(3), precipitation_probability: chances } }
    const now = at(clock)
    const settled = PROVIDERS.filter((provider) => provider.enabled).map(({ id }) => ({
      status: 'fulfilled',
      value: ['icon_d2', 'ecmwf_ifs', 'gfs'].includes(id) ? normalizeOpenMeteo(raw, now) : { providerStatus: 'not-applicable' },
    }))
    const { currentRain, consensus } = buildResult(settled, now, { observedAt: new Date(now - 5 * 60_000).toISOString(), raining: true })
    return { state: currentRain.state, chance: Math.round(consensus.precipitationProbability) }
  }

  it('says the same one minute before and after it', () => {
    for (const chances of [[90, 90, 40, 40, 40], [40, 40, 90, 90, 90], [90, 90, 5, 5, 5], [5, 5, 95, 95, 95]]) {
      expect(result('13:59', chances).state, String(chances)).toBe(result('14:01', chances).state)
    }
  })

  it('leaves the chance on the page to the whole hour', () => {
    expect([result('13:59', [90, 90, 40, 40, 40]).chance, result('14:01', [90, 90, 40, 40, 40]).chance]).toEqual([78, 21])
  })

  it('believes the hour itself in its middle', () => {
    expect(result('13:30', [5, 95, 5, 5, 5]).state).toBe('raining')
    expect(result('13:30', [95, 5, 95, 95, 95]).state).not.toBe('raining')
  })
})

describe('how hard it rains by a gauge', () => {
  const NOW = Date.parse('2026-12-25T14:05:00Z')
  const gauge = (id: string, precipitation: number, precipitationIntervalMinutes: number | null) =>
    source(id, precipitation, { precipitationIntervalMinutes, distanceKm: 4, observedAt: new Date(NOW - 3 * 60_000).toISOString() })
  const picture: RadarRain = { observedAt: new Date(NOW - 5 * 60_000).toISOString(), raining: true }
  const rain = (...gauges: ReturnType<typeof gauge>[]) => {
    const { state, observedMm60 } = buildCurrentRain(gauges, NOW, { radar: picture, temperature: 6, expectedCode: 61, chance: 5 })
    return { state, observedMm60 }
  }

  it('does not make a downpour of one tip in a one-minute sum', () => {
    // The smallest amount a Slovak gauge can report was shown as "právě naměřeno 6 mm/h". It still confirms the radar.
    expect(rain(gauge('shmu', 0.1, 1))).toEqual({ state: 'raining', observedMm60: null })
  })

  it('takes the amount from the gauges that measured long enough', () => {
    expect(rain(gauge('geosphere', 0.2, 10)).observedMm60).toBeCloseTo(1.2)
    expect(rain(gauge('brightsky', 0.8, 60)).observedMm60).toBeCloseTo(0.8)
    // Netatmo and Wunderground send mm an hour.
    expect(rain(gauge('netatmo', 1.5, null)).observedMm60).toBeCloseTo(1.5)
    expect(rain(gauge('shmu', 0.1, 1), gauge('geosphere', 0.2, 10)).observedMm60).toBeCloseTo(1.2)
  })
})
