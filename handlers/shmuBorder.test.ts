import { describe, expect, it, vi } from 'vitest'
import { borderReport, gaugeTotals, nearbyDistricts, parseSlovakAlerts, slovakBorderAt } from './shmuBorder'

const now = Date.parse('2026-12-31T14:35:00Z')
const rows = [30, 31, 32, 33, 34].map(minute => ({
  ind_zra: 14040, minuta: '2026-12-31T14:' + minute + ':00', zra_uhrn: 0.02,
}))
const feed = (entries: string) => '<feed><id>tag:meteoalarm.org,2021-02-19:SK</id>' + entries + '</feed>'
const wind = [
  '<entry><cap:geocode><valueName>EMMA_ID</valueName><value>SK206</value></cap:geocode>',
  '<cap:identifier>SI1</cap:identifier><cap:areaDesc>Skalica</cap:areaDesc><cap:event>Moderate wind warning</cap:event>',
  '<cap:onset>2026-12-31T14:00:00+00:00</cap:onset><cap:expires>2026-12-31T16:00:00+00:00</cap:expires>',
  '<cap:severity>Moderate</cap:severity><cap:scope>Public</cap:scope><cap:status>Actual</cap:status>',
  '<cap:message_type>Alert</cap:message_type></entry>',
].join('')

describe('Slovak border', () => {
  it('only asks near the shared border, including the Beskydy end', async () => {
    expect(nearbyDistricts(48.85, 17.13)).toContain('SK206')
    expect(nearbyDistricts(49.57, 18.76)).toContain('SK502')
    expect(nearbyDistricts(49.19, 16.61)).toEqual([])
    const fetch = vi.spyOn(globalThis, 'fetch')
    try {
      expect(await slovakBorderAt(50.08, 14.43)).toBeNull()
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      fetch.mockRestore()
    }
  })

  it('requires five distinct consecutive minutes and preserves a dry reading', () => {
    expect(gaugeTotals([...rows, rows[2]])[0]).toMatchObject({ name: 'Skalica', mm: 0.1, time: '2026-12-31T14:34:00.000Z' })
    expect(gaugeTotals(rows.map(r => ({ ...r, zra_uhrn: 0 })))[0].mm).toBe(0)
    expect(gaugeTotals(rows.filter((_, i) => i !== 2))).toEqual([])
    expect(gaugeTotals([...rows.slice(0, 4), { ...rows[4], zra_uhrn: null }])).toEqual([])
  })

  it('keeps only current public alerts for nearby Slovak districts and recent nearby gauges', () => {
    const alerts = parseSlovakAlerts(feed(wind + wind + wind.replace('Actual', 'Test').replace('SI1', 'TEST') + wind.replace('Alert', 'Cancel').replace('SI1', 'CANCEL')))
    const totals = gaugeTotals(rows)
    const result = borderReport(48.85, 17.13, ['SK206'], totals, alerts, now)
    expect(result.warnings.map(w => w.id)).toEqual(['SI1'])
    expect(result.rain.name).toBe('Skalica')
    expect(borderReport(49.57, 18.76, ['SK502'], totals, alerts, now)).toEqual({ rain: null, warnings: [] })
    expect(borderReport(48.85, 17.13, ['SK206'], totals, alerts, now + 7200000)).toEqual({ rain: null, warnings: [] })
  })

  it('distinguishes an empty feed from an outage', () => {
    expect(parseSlovakAlerts(feed(''))).toEqual([])
    expect(() => parseSlovakAlerts('<html>')).toThrow()
    expect(borderReport(48.85, 17.13, ['SK206'], null, null, now).warnings).toBeNull()
  })
})
