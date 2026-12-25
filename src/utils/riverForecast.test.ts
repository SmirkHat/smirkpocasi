import { describe, expect, it } from 'vitest'
import type { RiverForecast } from './riverForecast'
import { forecastSummary } from './riverForecast'
import type { RiverStation } from './riverStations'

// Local time, like the clock on the page. 25 December 2026 is a Friday.
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString()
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
