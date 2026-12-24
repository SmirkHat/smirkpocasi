import { describe, expect, it } from 'vitest'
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
  function page({ gauges = [] as number[], picture = null as RadarRain | null, code = CLOUDY, temperature = 15, gaugeAge = 20 }) {
    const station = (precipitation: number) => ({
      precipitation,
      precipitationIntervalMinutes: 10,
      observedAt: minutesAgo(gaugeAge),
      distanceKm: 4,
      temperature,
    })
    const model = { temperature, humidity: 80, weatherCode: code }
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

  it('believes a wet radar over dry gauges and dry models', () => {
    expect(page({ gauges: [0, 0], picture: radar(true) })).toMatchObject({ state: 'raining', code: RAIN })
  })

  it('believes a dry radar over a wet gauge and wet models', () => {
    expect(page({ gauges: [0.4], picture: radar(false), code: RAIN })).toEqual({ state: 'not-raining', code: CLOUDY, amount: null })
  })

  it('knows nothing without a radar and without gauges', () => {
    expect(page({ code: RAIN })).toMatchObject({ state: 'unknown', code: RAIN })
    expect(page({ code: CLOUDY })).toMatchObject({ state: 'unknown', code: CLOUDY })
  })

  it('needs an amount of rain for a wet icon, not only drizzle codes', () => {
    const drizzle = (precipitation: number) => {
      const model = { temperature: 5, humidity: 90, weatherCode: 51, precipitation, precipitationIntervalMinutes: 60 }
      const values: Record<string, unknown> = { ecmwf_ifs_eps_mean: model, gefs025_mean: model, ecmwf_aifs: model }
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
    expect(page({ gauges: [0, 0], picture: radar(true), temperature: -3 })).toMatchObject({ state: 'raining', code: 71 })
  })

  it('keeps an expected storm when only old gauges are dry', () => {
    expect(page({ gauges: [0, 0], code: 95 })).toMatchObject({ state: 'unknown', code: 95 })
    expect(page({ gauges: [0, 0], code: 95, picture: radar(false) })).toMatchObject({ state: 'not-raining', code: CLOUDY })
  })

  it('never lets the icon contradict the sentence', () => {
    const wet = (code: number) => code >= 51
    for (const picture of [null, radar(true), radar(false), radar(false, 40)])
      for (const gauges of [[], [0], [0.3], [0, 0], [0, 0.3], [0.3, 0.3]])
        for (const code of [0, CLOUDY, 45, RAIN, 73, 95])
          for (const temperature of [-5, 1, 2, 15])
            for (const gaugeAge of [20, 60]) {
              const shown = page({ gauges, picture, code, temperature, gaugeAge })
              const label = JSON.stringify({ picture, gauges, code, temperature, gaugeAge, shown })
              if (shown.state === 'raining' || shown.state === 'probably-raining') expect(wet(shown.code), label).toBe(true)
              else expect(shown.amount, label).toBeNull()
              if (shown.state === 'not-raining') expect(wet(shown.code), label).toBe(false)
            }
  })
})
