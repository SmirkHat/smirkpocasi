import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RiverForecast } from './riverForecast'
import { expectedFloodLevel, floodForecastText, forecastNotice, forecastSummary, forecastText, riverLine } from './riverForecast'
import type { RiverStation } from './riverStations'

// Prague time. 25 December 2026 is a Friday.
const at = (day: number, hour: number) => new Date(Date.UTC(2026, 11, day, hour - 1)).toISOString()
const NOW = Date.parse(at(25, 4))

function forecast(peak: number, last: number, extra: Partial<RiverForecast> = {}): RiverForecast {
  const top = { t: at(26, 1), v: peak }
  return { issuedAt: at(24, 7), peak: top, points: [top, { t: at(27, 6), v: last }], floodLevel: 0, ...extra }
}

const river = (height: number, ahead: RiverForecast | null, extra: Partial<RiverStation> = {}): RiverStation => ({
  id: 1,
  name: 'Ostrava',
  height,
  dry: 50,
  spa1: 250,
  spa2: 300,
  spa3: 350,
  spaPct: (height / 250) * 100,
  floodLevel: 0,
  forecast: ahead,
  ...extra,
})

describe('forecastSummary', () => {
  it('gives the top of a rise with its day, otherwise where the river ends up', () => {
    expect(forecastSummary(river(120, forecast(135, 124)), NOW)).toBe('nejvýš 135 cm zítra')
    expect(forecastSummary(river(140, forecast(135, 124)), NOW)).toBe('v neděli 124 cm')
    expect(forecastSummary(river(120, null), NOW)).toBeNull()
  })

  it('names the day of the calendar, not of the next 24 hours', () => {
    const topAt = (day: number, hour: number) => forecastSummary(river(120, forecast(135, 124, { peak: { t: at(day, hour), v: 135 } })), NOW)
    expect(topAt(25, 23)).toBe('nejvýš 135 cm dnes')
    expect(topAt(26, 0)).toBe('nejvýš 135 cm zítra')
    expect(topAt(27, 0)).toBe('nejvýš 135 cm v neděli')
  })
})

describe('forecastText', () => {
  // Numbers stay with their units at the end of a line.
  const text = (station: RiverStation) => forecastText(station, NOW)?.replaceAll('\u00a0', ' ') ?? null

  it('speaks of a clear rise that gets at least half way to the first level', () => {
    expect(text(river(100, forecast(155, 140)))).toBe('ČHMÚ čeká zítra vzestup na 155 cm, 1. stupeň je 250 cm.')
    expect(text(river(100, forecast(145, 140)))).toBeNull()
    expect(text(river(150, forecast(155, 140)))).toBeNull()
  })

  it('names the flood level it reaches, the source and the time of issue', () => {
    const flood = river(120, forecast(261, 200, { floodLevel: 1 }))
    expect(text(flood)).toBe('Podle předpovědi ČHMÚ z 24. 12. 07:00 může zítra dosáhnout 1. povodňového stupně (261 cm).')
    expect(floodForecastText(flood, NOW)).toBe(forecastText(flood, NOW))
    expect(floodForecastText(river(100, forecast(155, 140)), NOW)).toBeNull()
  })

  it('does not announce a flood level that already applies, only what comes on top of it', () => {
    const flooded = { floodLevel: 1, spaPct: 104 }
    expect(expectedFloodLevel(river(260, forecast(255, 200, { floodLevel: 1 }), flooded))).toBeNull()
    expect(text(river(260, forecast(255, 200, { floodLevel: 1 }), flooded))).toBeNull()
    expect(text(river(255, forecast(290, 200, { floodLevel: 1 }), flooded))).toBe('ČHMÚ čeká zítra vzestup na 290 cm, 2. stupeň je 300 cm.')
    expect(text(river(255, forecast(310, 200, { floodLevel: 2 }), flooded))).toContain('2. povodňového stupně (310 cm)')
  })

  it('says nothing without a forecast, and never that no flood is coming', () => {
    const silent = [river(100, null), river(100, forecast(101, 90)), river(100, forecast(155, 140), { spa1: null })]
    expect(silent.map(text)).toEqual([null, null, null])
    expect(silent.map((station) => floodForecastText(station, NOW))).toEqual([null, null, null])
    expect(forecastNotice(silent, NOW)).toBeNull()
  })
})

describe('forecastNotice', () => {
  it('names the nearest gauge that a forecast takes to a flood level, with the time of issue', () => {
    const flood = (name: string, distance: number) => river(120, forecast(261, 200, { floodLevel: 1 }), { name, distance })
    const notice = (stations: RiverStation[]) => forecastNotice(stations, NOW)?.replaceAll('\u00a0', ' ')
    expect(notice([flood('Bakov', 12), river(100, null)])).toBe('Podle předpovědi ČHMÚ z 24. 12. 07:00 může Bakov (12 km) zítra dosáhnout 1. povodňového stupně.')
    expect(notice([flood('A', 1), flood('B', 2), flood('C', 3)])).toMatch(/může A \(1 km\) zítra .* Dalších stanic: 2\.$/)
  })
})

describe('riverLine', () => {
  const gauge = (extra: Partial<RiverForecast> = {}, station: Partial<RiverStation> = {}) => {
    const { forecast: ahead, ...rest } = river(120, forecast(261, 200, { floodLevel: 1, ...extra }), { river: 'Ostravice', time: at(25, 3), ...station })
    return { ...rest, forecast: ahead! }
  }

  it('quotes ČHMÚ with the time of issue and opens the numbers it stands on', () => {
    const line = riverLine(gauge(), NOW)!
    expect(line.kind).toBe('river')
    expect(line.text.replaceAll('\u00a0', ' ')).toBe('ČHMÚ (24. 12.): Ostravice zítra možná 1. povodňový stupeň.')
    expect(line.details!.rows).toEqual([
      { name: 'Naměřeno', note: 'Ostrava, 25. 12. 03:00', value: '120 cm' },
      { name: 'Nejvýš v předpovědi', note: 'zítra', value: '261 cm' },
      { name: '1. povodňový stupeň', value: 'od 250 cm' },
    ])
    expect(line.details!.credit.text).toBe('Data: ČHMÚ, předpověď z 24. 12. 07:00')
    // The warnings have moved on the page before, and mostly there are none to look for.
    expect(line.details!.text).toBe('Předpověď není výstraha, tu vydává ČHMÚ zvlášť. Další stanice jsou na stránce Voda.')
  })

  it('leaves out a limit that ČHMÚ gives as a flow', () => {
    expect(riverLine(gauge({}, { spa1: null, spa2: null, spa3: null }), NOW)!.details!.rows).toHaveLength(2)
  })

  it('is silent without a forecast that reaches a higher level than now, and an hour after its top', () => {
    const top = Date.parse(at(26, 1))
    expect(riverLine(null, NOW)).toBeNull()
    expect(riverLine(undefined, NOW)).toBeNull()
    expect(riverLine(gauge({ floodLevel: 0 }), NOW)).toBeNull()
    expect(riverLine(gauge({}, { floodLevel: 1 }), NOW)).toBeNull()
    expect(riverLine(gauge(), top + 59 * 60_000)).not.toBeNull()
    expect(riverLine(gauge(), top + 60 * 60_000)).toBeNull()
  })

  it('goes with the day of its top, because "v pátek" said on Saturday means the next one', () => {
    const midnight = Date.parse(at(26, 0))
    const fridayNight = gauge({ peak: { t: new Date(midnight - 20 * 60_000).toISOString(), v: 261 } })
    expect(riverLine(fridayNight, midnight - 1)!.text).toContain('dnes')
    expect(riverLine(fridayNight, midnight)).toBeNull()
  })
})

describe('on a phone in another time zone', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('keeps the clock and the days of Czech rivers', () => {
    const { river: name, time, forecast: ahead } = { river: 'Ostravice', time: at(25, 3), forecast: forecast(261, 200, { floodLevel: 1 }) }
    const station = river(120, ahead, { river: name, time })
    const said = () => {
      const now = Date.parse(at(25, 8))
      const line = riverLine({ ...station, forecast: ahead }, now)
      return [line, forecastText(station, now), forecastNotice([station], now), forecastSummary(station, now)]
    }
    const inPrague = said()
    expect(JSON.stringify(inPrague)).toMatch(/zítra.*24\. 12\. 07:00/)
    vi.stubEnv('TZ', 'America/New_York')
    expect(new Date(at(25, 3)).getHours()).toBe(21)
    expect(said()).toEqual(inPrague)
  })
})
