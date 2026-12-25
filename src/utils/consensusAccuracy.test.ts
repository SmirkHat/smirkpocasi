import { describe, expect, it } from 'vitest'
import { normalizeAladin } from '../api/normalizers/aladin'
import { normalizeOpenMeteo } from '../api/normalizers/openmeteo'
import { normalizePocasiCz } from '../api/normalizers/pocasicz'
import { buildMergedForecastDays } from './hourlyForecast'
import { buildCurrentRain, buildPrecipitationGroups, buildResult } from './consensusCore'
import { robustAggregate, robustMean, weatherCodeConsensus, weightedMedian } from './robustAggregate'
import { PROVIDERS } from '../config/providers'
import {
  calculateAbsoluteHumidity,
  calculateApparentTemperature,
  calculateDewPoint,
  calculateRelativeHumidity,
  calculateVaporPressureDeficit,
  calculateWetBulbTemperature,
  parsePragueTime,
} from './weatherMath'

const NOW = Date.parse('2026-10-30T17:30:00Z')

function hours(values: unknown[]) {
  const time = values.map((_, hour) => `2026-10-30T${String(hour).padStart(2, '0')}:00`)
  return { time, temperature_2m: values }
}

describe('Open-Meteo "now" value', () => {
  // 18:30 Prague: must be between the 18:00 and 19:00 slots, never the midnight one.
  const temperatures = Array.from({ length: 24 }, (_, hour) => hour)

  it('interpolates hourly data when the endpoint has no current block', () => {
    const result = normalizeOpenMeteo({ utc_offset_seconds: 3600, hourly: hours(temperatures) }, NOW)
    expect(result.temperature).toBeCloseTo(18.5)
  })

  it('prefers the current block when there is one', () => {
    const result = normalizeOpenMeteo(
      { utc_offset_seconds: 3600, current: { temperature_2m: 9.1 }, hourly: hours(temperatures) },
      NOW,
    )
    expect(result.temperature).toBe(9.1)
  })

  it('bridges sparse 6-hourly models and never invents a value from a far hour', () => {
    const sparse = temperatures.map((value, hour) => (hour % 6 === 0 ? value : null))
    const twoHoursEarlier = NOW - 2 * 60 * 60 * 1000
    expect(normalizeOpenMeteo({ utc_offset_seconds: 3600, hourly: hours(sparse) }, twoHoursEarlier).temperature).toBeCloseTo(16.5)

    const onlyMidnight = temperatures.map((value, hour) => (hour === 0 ? value : null))
    expect(normalizeOpenMeteo({ utc_offset_seconds: 3600, hourly: hours(onlyMidnight) }, NOW).temperature).toBeNull()
  })

  it('reports the interval of the current precipitation sum', () => {
    const result = normalizeOpenMeteo(
      { utc_offset_seconds: 3600, current: { precipitation: 0.5, interval: 900 }, hourly: hours(temperatures) },
      NOW,
    )
    expect(result.precipitationIntervalMinutes).toBe(15)
  })
})

describe('Aladin "now" value', () => {
  const data = {
    forecastTimeIso: '2026-10-30 13:00:00',
    weatherIconNames: ['wi_day_cloud', 'wi_day', 'wi_night_cloud', 'wi_night'],
    parameterValues: {
      TEMPERATURE: [13, 14, 15, 16, 17, 18, 19],
      HUMIDITY: [0.5, 0.5, 0.5, 0.5, 0.5, 0.6, 0.7],
      CLOUDS_TOTAL: [0.2, 0.2, 0.2, 0.2, 0.2, 0.75, 0.75],
      PRESSURE: [102800, 102800, 102800, 102800, 102800, 102900, 103000],
    },
  }

  it('reads the current hour, not the start of the model run', () => {
    expect(normalizeAladin(data, NOW).temperature).toBeCloseTo(18.5)
  })

  it('knows that one icon covers two hours', () => {
    expect(normalizeAladin(data, NOW).iconName).toBe('wi_night_cloud')
    expect(normalizeAladin(data, NOW).weatherCode).toBe(2)
  })

  it('converts cloud fractions to percent', () => {
    expect(normalizeAladin(data, NOW).cloudCover).toBeCloseTo(75)
  })
})

describe('robust aggregation', () => {
  it('splits an even vote instead of always taking the colder member', () => {
    expect(
      weightedMedian([
        { value: 8, weight: 1 },
        { value: 10, weight: 1 },
      ]),
    ).toBe(9)
  })

  it('uses information from all members, unlike a median', () => {
    const entries = [8, 9, 9.2, 10, 10.5].map((value) => ({ value, weight: 1 }))
    expect(robustMean(entries)).toBeCloseTo(9.34)
  })

  it('is not dragged away by one wild member', () => {
    const entries = [9, 9.2, 9.4, 9.6, 9.8].map((value) => ({ value, weight: 1 }))
    const mean = robustMean([...entries, { value: 40, weight: 1 }]) as number
    expect(mean).toBeLessThan(10.5)
  })

  it('does not let a majority of dry models erase scattered showers from the hourly total', () => {
    const entries = [0, 0, 0, 0, 3, 5].map((value) => ({ value, weight: 1 }))
    expect(robustAggregate(entries, { tolerance: 25, limits: [0, 250], mean: true })).toBeCloseTo(8 / 6)
  })

  it('votes on the kind of weather before the exact code', () => {
    const code = weatherCodeConsensus([
      { value: 3, weight: 5 },
      { value: 61, weight: 3 },
      { value: 63, weight: 2 },
      { value: 80, weight: 2 },
    ])
    expect(code).toBe(61)
  })
})

describe('precipitation', () => {
  it('compares sources in mm/h regardless of their reporting interval', () => {
    const groups = buildPrecipitationGroups([
      { id: 'icon_d2', name: 'a', status: 'ok', weight: 1, precipitation: 0.5, precipitationIntervalMinutes: 15 },
      { id: 'gfs', name: 'b', status: 'ok', weight: 1, precipitation: 2, precipitationIntervalMinutes: 60 },
    ])
    expect(groups.openMeteo.value).toBeCloseTo(2)
  })

  it('ignores a rain gauge too far away to describe this place', () => {
    const fresh = new Date().toISOString()
    const result = buildCurrentRain([
      { id: 'chmi', name: 'x', status: 'ok', precipitation: 3, observedAt: fresh, distanceKm: 80 },
    ])
    expect(result.state).toBe('unknown')
  })
})

describe('consensus with stations', () => {
  const enabled = PROVIDERS.filter((provider) => provider.enabled)
  const observedAt = new Date(NOW - 10 * 60 * 1000).toISOString()

  function settledFor(values: Record<string, Record<string, unknown>>) {
    return enabled.map((provider) =>
      values[provider.id]
        ? { status: 'fulfilled', value: values[provider.id] }
        : { status: 'fulfilled', value: { providerStatus: 'not-applicable' } },
    )
  }

  const models = {
    ecmwf_ifs: { temperature: 8, humidity: 70, weatherCode: 3 },
    icon_d2: { temperature: 8, humidity: 70, weatherCode: 3 },
    gfs: { temperature: 8, humidity: 70, weatherCode: 3 },
  }

  it('moves the current temperature towards a fresh nearby station', () => {
    const result = buildResult(
      settledFor({ ...models, chmi: { temperature: 10, humidity: 70, observedAt, distanceKm: 3 } }),
      NOW,
    )
    expect(result.consensus.temperature).toBeGreaterThan(8.8)
    expect(result.consensus.temperature).toBeLessThan(10)
    expect(result.observationBlend.temperature.stations).toBe(1)
    expect(result.includedSourceIds).toContain('chmi')
  })

  it('moves a station reading to the altitude of the place before blending', () => {
    // 200 m above the place, so 6.7 °C up there matches the models' 8 °C down here.
    const result = buildResult(
      settledFor({
        ...models,
        gfs: { ...models.gfs, raw: { elevation: 250 } },
        chmi: { temperature: 6.7, humidity: 70, observedAt, distanceKm: 3, elevation: 450 },
      }),
      NOW,
    )
    expect(result.consensus.temperature).toBeCloseTo(8)
    expect(result.observationBlend.temperature.stations).toBe(1)
  })

  it('ignores a station whose reading cannot be the same air, or is stale, far away or from the future', () => {
    for (const station of [
      { temperature: 0, humidity: 70, observedAt, distanceKm: 3 },
      { temperature: 10, humidity: 70, observedAt: new Date(NOW - 5 * 3600 * 1000).toISOString(), distanceKm: 3 },
      { temperature: 10, humidity: 70, observedAt, distanceKm: 120 },
      { temperature: 10, humidity: 70, observedAt: new Date(NOW + 43 * 60 * 1000).toISOString(), distanceKm: 3 },
    ]) {
      const result = buildResult(settledFor({ ...models, chmi: station }), NOW)
      expect(result.temperatureMeasurement).toBeNull()
      expect(result.consensus.temperature).toBeCloseTo(8)
    }
  })

  it('accepts a clock a few minutes fast, but never names a time that has not come', () => {
    const early = new Date(NOW + 3 * 60 * 1000).toISOString()
    const result = buildResult(settledFor({ ...models, chmi: { temperature: 10, observedAt: early, distanceKm: 3 } }), NOW)
    expect(result.temperatureMeasurement?.newestAt).toBe(new Date(NOW).toISOString())
  })

  it('compares an older reading with what the models said at its time', () => {
    // A sunny morning: the models climb from 4 °C at nine to 8 °C at eleven, and the station agrees with them.
    const hourly = { time: ['2026-01-15T07:00', '2026-01-15T08:00', '2026-01-15T09:00', '2026-01-15T10:00', '2026-01-15T11:00', '2026-01-15T12:00', '2026-01-15T13:00'], temperature_2m: [0, 2, 4, 6, 8, 10, 12] }
    const now = Date.parse('2026-01-15T11:00:00Z')
    const model = { temperature: 8, humidity: 70, weatherCode: 3, raw: { hourly, utc_offset_seconds: 0, elevation: 200 } }
    const reading = (temperature: number) => ({ temperature, observedAt: '2026-01-15T10:00:00Z', distanceKm: 3, elevation: 200 })
    const shown = (temperature: number) =>
      buildResult(settledFor({ icon_d2: model, ecmwf_ifs: model, gfs: model, chmi: reading(temperature) }), now).consensus.temperature
    expect(shown(6)).toBeCloseTo(8)
    expect(shown(7)).toBeGreaterThan(8.6)
  })

  it('lets the stations around decide together, closer and similarly high ones more', () => {
    const station = (stationId: string, temperature: number, distanceKm: number, elevation: number) => ({
      stationId, stationName: stationId, temperature, dewPoint: null, observedAt, distanceKm, elevation,
    })
    const place = { ...models, icon_d2: { ...models.icon_d2, raw: { elevation: 200 } } }
    const stations = [station('A', 10, 4, 200), station('B', 6, 12, 200), station('C', 3.4, 4, 600)]
    const result = buildResult(settledFor({ ...place, chmi: { temperature: 10, observedAt, distanceKm: 4, stations } }), NOW)
    expect(result.observationBlend.temperature.stations).toBe(3)
    expect(result.temperatureMeasurement).toEqual({ stations: 3, nearestKm: 4, newestAt: observedAt })
    expect(result.consensus.temperature).toBeGreaterThan(8)
    expect(result.consensus.temperature).toBeLessThan(9)
    const chips = result.fieldSources.temperature.filter(({ id }: { id: string }) => id.startsWith('chmi'))
    expect(chips.map(({ id, name, value }: any) => [id, name, value])).toEqual([
      ['chmi-A', 'ČHMÚ A', 10],
      ['chmi-B', 'ČHMÚ B', 6],
      ['chmi-C', 'ČHMÚ C', 3.4],
    ])
  })

  describe('next to the Polish border', () => {
    // Vidnava, 228 m, the night of 8 April 2026. Of 117 nights there this one is closest to the average: with the Polish
    // stations the mean error fell from 1.66 to 1.36 °C, and 92 nights got better.
    const NIGHT = [
      { at: '2026-04-08T21:00:00Z', measured: 4.1, czech: [4.8, 1.9, 3.4, 2.6, -3.7], polish: [4.9, 5.1, 2] },
      { at: '2026-04-08T23:00:00Z', measured: -0.3, czech: [2.3, -1.3, 2.6, -0.6, -3.8], polish: [2.2, 4.4, -2] },
      { at: '2026-04-09T01:00:00Z', measured: 0.3, czech: [4.1, -1, 0.5, 0.4, -4], polish: [-0.7, 4.6, -1.9] },
      { at: '2026-04-09T03:00:00Z', measured: 2.2, czech: [2.8, 0.4, 1.8, 1.4, -4.7], polish: [0.8, 1.8, -3] },
    ]
    const CZECH = [['Javorník', 13.3, 284], ['Uhelná', 15.6, 615], ['Jeseník', 16.3, 502], ['Zlaté Hory', 20, 444], ['Šerák', 22, 1328]] as const
    const POLISH = [['Meszno', 7.1, 213], ['Głuchołazy', 16.3, 348], ['Lądek-Zdrój', 24.3, 450]] as const
    const hourly = {
      time: ['08T20', '08T21', '08T22', '08T23', '09T00', '09T01', '09T02', '09T03', '09T04'].map((hour) => `2026-04-${hour}:00`),
      temperature_2m: [3.9, 2.6, 1.8, 1.6, 3.4, 3.4, 3.2, 2.3, 1.7],
    }

    function shownAt({ at, czech, polish }: (typeof NIGHT)[number], withPoland: boolean) {
      const now = Date.parse(at)
      const network = (places: typeof CZECH | typeof POLISH, temperatures: number[], ageMinutes: number) => {
        const stations = places.map(([stationName, distanceKm, elevation], index) => ({
          stationId: stationName, stationName, distanceKm, elevation, temperature: temperatures[index], dewPoint: null,
          observedAt: new Date(now - ageMinutes * 60_000).toISOString(),
        }))
        return { ...stations[0], stations }
      }
      const model = { temperature: hourly.temperature_2m[hourly.time.indexOf(at.slice(0, 16))], raw: { hourly, utc_offset_seconds: 0, elevation: 228 } }
      const chmi = network(CZECH, czech, 30)
      return buildResult(settledFor({ icon_d2: model, ecmwf_ifs: model, chmi, ...(withPoland && { imgw: network(POLISH, polish, 50) }) }), now)
    }
    const meanError = (withPoland: boolean) =>
      NIGHT.reduce((sum, moment) => sum + Math.abs(shownAt(moment, withPoland).consensus.temperature - moment.measured), 0) / NIGHT.length

    it('gets closer to the truth with the Polish stations on a typical night', () => {
      expect(meanError(false)).toBeCloseTo(1.63, 1)
      expect(meanError(true)).toBeCloseTo(1.39, 1)
    })

    it('names the Polish stations and counts them half', () => {
      const chips = shownAt(NIGHT[0], true).fieldSources.temperature.filter(({ id }: { id: string }) => id.startsWith('imgw'))
      expect(chips.map(({ id, name }: any) => [id, name])).toEqual([['imgw-Meszno', 'IMGW Meszno'], ['imgw-Głuchołazy', 'IMGW Głuchołazy'], ['imgw-Lądek-Zdrój', 'IMGW Lądek-Zdrój']])
      expect(chips[0].weight).toBeCloseTo(0.5 * Math.exp(-7.1 / 15 - 15 / 125))
    })
  })

  describe('one station against the others', () => {
    const around = (...temperatures: number[]) => {
      const stations = temperatures.map((temperature, index) => ({
        stationId: `S${index}`, stationName: `S${index}`, temperature, dewPoint: null, observedAt, distanceKm: 3 + index, elevation: 200,
      }))
      const place = { ...models, icon_d2: { ...models.icon_d2, raw: { elevation: 200 } } }
      return buildResult(settledFor({ ...place, chmi: { temperature: temperatures[0], observedAt, distanceKm: 3, stations } }), NOW)
    }
    const used = (result: ReturnType<typeof around>) => result.temperatureMeasurement?.stations

    it('leaves out a reading that no other station supports, also the closest one', () => {
      const result = around(13, 8, 8.4, 7.8, 8.2)
      expect(used(result)).toBe(4)
      expect(result.consensus.temperature).toBeCloseTo(8.1, 0)
      expect(result.temperatureMeasurement?.nearestKm).toBe(4)
    })

    it('keeps a cold valley that a second station confirms', () => {
      const result = around(3, 3.6, 8, 8.2, 8.4)
      expect(used(result)).toBe(5)
      expect(result.consensus.temperature).toBeLessThan(6.6)
    })

    it('does not judge with fewer than four readings', () => {
      expect(used(around(12, 8, 8))).toBe(3)
    })

    it('trusts the models when no two stations agree', () => {
      const result = around(3, 6, 9, 12)
      expect(result.temperatureMeasurement).toBeNull()
      expect(result.consensus.temperature).toBeCloseTo(8)
    })
  })

  it('weighs two stations that disagree instead of picking the heavier one', () => {
    const shown = (airport: number) =>
      buildResult(
        settledFor({
          ...models,
          chmi: { temperature: 9, observedAt, distanceKm: 5 },
          aviation: { temperature: airport, observedAt, distanceKm: 6 },
        }),
        NOW,
      ).consensus.temperature
    expect(shown(7)).toBeLessThan(shown(9))
    expect(Math.abs(shown(7) - 8)).toBeLessThan(0.2)
  })

  it('still produces values when only stations answered', () => {
    const result = buildResult(settledFor({ chmi: { temperature: 10, humidity: 70, observedAt, distanceKm: 3 } }), NOW)
    expect(result.consensus.temperature).toBe(10)
  })

  it('lets rain gauges overrule a dry model forecast', () => {
    const result = buildResult(
      settledFor({
        ...models,
        chmi: { temperature: 8, precipitation: 0.2, precipitationIntervalMinutes: 10, observedAt, distanceKm: 3 },
      }),
      NOW,
    )
    expect(result.currentRain.state).toBe('raining')
    expect(result.consensus.weatherCode).toBe(61)
  })

  it('gives ICON-D2 its higher weight for temperature but not for wind', () => {
    const { fieldSources } = buildResult(settledFor({ icon_d2: { temperature: 8, windSpeed: 10 } }), NOW)
    expect(fieldSources.temperature[0].weight).toBe(15)
    expect(fieldSources.windSpeed[0].weight).toBe(5)
  })

  it('weights wind direction by wind speed', () => {
    const result = buildResult(
      settledFor({
        ecmwf_ifs: { temperature: 8, windDirection: 90, windSpeed: 40 },
        icon_d2: { temperature: 8, windDirection: 270, windSpeed: 2 },
        gfs: { temperature: 8, windDirection: 270, windSpeed: 2 },
      }),
      NOW,
    )
    expect(result.consensus.windDirection).toBeCloseTo(90, 0)
  })

  it('no longer ships the raw Yr payload', () => {
    expect(buildResult(settledFor(models), NOW)).not.toHaveProperty('yr')
  })
})

describe('values computed from the final consensus', () => {
  const enabled = PROVIDERS.filter((provider) => provider.enabled)
  const observedAt = new Date(NOW - 10 * 60 * 1000).toISOString()

  function settledFor(values: Record<string, Record<string, unknown>>) {
    return enabled.map((provider) =>
      values[provider.id]
        ? { status: 'fulfilled', value: values[provider.id] }
        : { status: 'fulfilled', value: { providerStatus: 'not-applicable' } },
    )
  }

  it('keeps temperature, dew point and humidity consistent with each other', () => {
    const { consensus } = buildResult(
      settledFor({
        ecmwf_ifs: { temperature: 6, dewPoint: 2, humidity: 60 },
        icon_d2: { temperature: 9, dewPoint: 5, humidity: 90 },
      }),
      NOW,
    )
    expect(consensus.humidity).toBeCloseTo(calculateRelativeHumidity(consensus.temperature, consensus.dewPoint) as number)
    expect(calculateDewPoint(consensus.temperature, consensus.humidity)).toBeCloseTo(consensus.dewPoint)
  })

  it('stays consistent after a station has moved temperature and dew point', () => {
    const { consensus, fieldSources, observationBlend } = buildResult(
      settledFor({
        ecmwf_ifs: { temperature: 8, humidity: 70 },
        icon_d2: { temperature: 8, humidity: 70 },
        chmi: { temperature: 10, humidity: 60, observedAt, distanceKm: 3 },
      }),
      NOW,
    )
    expect(observationBlend.dewPoint.stations).toBe(1)
    expect(consensus.humidity).toBeCloseTo(calculateRelativeHumidity(consensus.temperature, consensus.dewPoint) as number)
    expect(fieldSources.humidity.map((entry: { id: string }) => entry.id)).toContain('chmi')
  })

  it('computes wet bulb, VPD and absolute humidity once instead of averaging what sources say', () => {
    const { consensus, fieldSources } = buildResult(
      settledFor({
        ecmwf_ifs: { temperature: 8, humidity: 70, wetBulbTemperature: 30, vaporPressureDeficit: 15, absoluteHumidity: 70 },
        icon_d2: { temperature: 8, humidity: 70 },
      }),
      NOW,
    )
    expect(consensus.wetBulbTemperature).toBeCloseTo(calculateWetBulbTemperature(consensus.temperature, consensus.humidity) as number)
    expect(consensus.vaporPressureDeficit).toBeCloseTo(calculateVaporPressureDeficit(consensus.temperature, consensus.humidity) as number)
    expect(consensus.absoluteHumidity).toBeCloseTo(calculateAbsoluteHumidity(consensus.temperature, consensus.humidity) as number)
    expect(fieldSources.wetBulbTemperature).toBeUndefined()
  })

  it('takes sunrise and sunset from one Open-Meteo model instead of averaging every source', () => {
    const { consensus, fieldSources } = buildResult(
      settledFor({
        weathercom: { temperature: 8, sunrise: 500, sunset: 900 },
        ecmwf_ifs: { temperature: 8, sunrise: 400, sunset: 1000 },
        icon_d2: { temperature: 8, sunrise: 400, sunset: 1000 },
      }),
      NOW,
    )
    expect(consensus.sunrise).toBe(400)
    expect(consensus.sunset).toBe(1000)
    expect(fieldSources.sunrise.map((entry: { id: string }) => entry.id)).toEqual(['ecmwf_ifs'])
  })

  it('still finds sunrise when no Open-Meteo model answered', () => {
    const { consensus } = buildResult(settledFor({ weathercom: { temperature: 8, sunrise: 500, sunset: 900 } }), NOW)
    expect(consensus.sunrise).toBe(500)
  })
})

describe('humidity and feels-like formulas', () => {
  it('keeps the wet bulb between dew point and temperature', () => {
    for (let temperature = -25; temperature <= 38; temperature += 3) {
      for (let humidity = 10; humidity <= 100; humidity += 5) {
        const wetBulb = calculateWetBulbTemperature(temperature, humidity) as number
        expect(wetBulb).toBeLessThanOrEqual(temperature + 0.001)
        expect(wetBulb).toBeGreaterThanOrEqual((calculateDewPoint(temperature, humidity) as number) - 0.001)
      }
    }
  })

  it('matches a psychrometric table value', () => {
    expect(calculateWetBulbTemperature(20, 50)).toBeCloseTo(13.8, 0)
    expect(calculateWetBulbTemperature(10, 100)).toBeCloseTo(10)
  })

  it('reverses the dew point calculation', () => {
    expect(calculateRelativeHumidity(15, calculateDewPoint(15, 64))).toBeCloseTo(64)
    expect(calculateRelativeHumidity(5, 6)).toBe(100)
  })

  it('does not jump where the wind chill formula used to take over', () => {
    const gap = (a: unknown, b: unknown) => Math.abs((a as number) - (b as number))
    expect(gap(calculateApparentTemperature(10, 80, 20), calculateApparentTemperature(10.1, 80, 20))).toBeLessThan(0.3)
    expect(gap(calculateApparentTemperature(5, 80, 4.8), calculateApparentTemperature(5, 80, 4.9))).toBeLessThan(0.3)
  })

  it('feels colder with more wind', () => {
    expect(calculateApparentTemperature(5, 80, 30) as number).toBeLessThan(calculateApparentTemperature(5, 80, 5) as number)
  })
})

describe('Počasí.cz', () => {
  const data = {
    current: { temp: 8 },
    place: { localNow: '2026-10-31T08:08:37+01:00' },
    daily: [
      { localDate: '2026-10-30', sunrise: '06:35', sunset: '16:38' },
      { localDate: '2026-10-31', sunrise: '06:37', sunset: '16:36' },
    ],
  }

  it('reads today, not the first row, which is yesterday', () => {
    expect(normalizePocasiCz(data).sunrise).toBe(6 * 60 + 37)
  })

  it('has no sun times rather than the wrong day', () => {
    expect(normalizePocasiCz({ ...data, daily: [data.daily[0]] }).sunrise).toBeNull()
  })
})

describe('Aladin hourly series', () => {
  const { days } = buildMergedForecastDays({
    forecastSeries: [
      {
        id: 'aladin',
        weight: 5,
        kind: 'aladin',
        data: {
          forecastTimeIso: '2026-10-30 12:00:00',
          forecastLength: 4,
          weatherIconNames: ['wi_day', 'wi_day', 'wi_cloud_rain_medium'],
          // ČHMÚ files rain two hours late: the shower of 14:00 to 16:00 sits at 16:00 and 17:00.
          parameterValues: { PRECIPITATION_TOTAL: [0.3, 0.3, -0.0002, 0, 0.8, 1.2], TEMPERATURE: [9, 9, 9, 9] },
        },
      },
    ],
  })

  it('counts a tiny negative amount as a dry hour, not as a missing one', () => {
    expect(days[0].hours.slice(0, 4).map((hour) => hour.precipMm)).toEqual([0, 0, 0.8, 1.2])
  })

  it('spreads one icon over two hours, takes rain from the later one and reads a bare day icon as clear sky', () => {
    expect(days[0].hours.slice(0, 4).map((hour) => hour.weatherCode)).toEqual([0, 0, 63, 63])
  })
})

describe('forecast time handling', () => {
  it('reads zoneless timestamps as Prague time in both summer and winter', () => {
    expect(parsePragueTime('2026-10-30T18:00').toISOString()).toBe('2026-10-30T17:00:00.000Z')
    expect(parsePragueTime('2026-07-01 18:00:00').toISOString()).toBe('2026-07-01T16:00:00.000Z')
    expect(parsePragueTime('2026-07-01T18:00:00Z').toISOString()).toBe('2026-07-01T18:00:00.000Z')
  })

  it('aligns zoneless and absolute-time sources into the same hour', () => {
    const { days } = buildMergedForecastDays({
      forecastSeries: [
        {
          id: 'model',
          weight: 1,
          kind: 'openmeteo',
          data: { time: ['2026-10-30T18:00'], temperature_2m: [10] },
        },
        {
          id: 'absolute',
          weight: 1,
          kind: 'steps',
          data: { steps: [{ time: '2026-10-30T17:00:00Z', temperature: 12 }] },
        },
      ],
    })
    expect(days[0].hours).toHaveLength(1)
    expect(days[0].hours[0].temperature).toBeCloseTo(11)
  })
})
