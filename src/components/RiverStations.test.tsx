import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { StationRow } from './RiverStations'

afterEach(() => vi.unstubAllEnvs())

it('shows every time of a Czech station in Prague time, wherever the phone is', () => {
  vi.stubEnv('TZ', 'America/New_York')
  const top = { t: '2026-12-26T06:00:00Z', v: 135 }
  const station = {
    id: 1,
    name: 'Ostrava',
    country: 'CZ',
    height: 126,
    time: '2026-12-25T06:10:00Z',
    history: [{ t: '2026-12-25T00:00:00Z', v: 124 }, { t: '2026-12-25T06:10:00Z', v: 126 }],
    forecast: { issuedAt: '2026-12-24T06:00:00Z', peak: top, points: [{ t: '2026-12-25T07:00:00Z', v: 127 }, top], floodLevel: 0 },
  }
  const html = renderToStaticMarkup(<StationRow station={station} now={Date.parse('2026-12-25T06:20:00Z')} startOpen />)
  const times = html.replace(/<[^>]*>/g, ' ').match(/\d+\. 12\. \d\d:\d\d/g)
  expect(times).toEqual(['25. 12. 07:10', '25. 12. 01:00', '26. 12. 07:00', '24. 12. 07:00'])
})
