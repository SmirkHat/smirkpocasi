import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import MarinePanel from '../components/MarinePanel'
import { parseSeaObservations, recentObservation } from './marineObservations'
import { runLegacyHandler } from './runLegacyHandler'

const now = Date.parse('2026-12-31T15:40:00Z')
const xml = `<Temperature_mora><Datum>31.12.2026</Datum>
  <Podatci><Postaja autom="0">Postaja</Postaja><Termin>07</Termin><Termin>13</Termin><Termin>16</Termin></Podatci>
  <Podatci><Postaja autom="0">Rovinj-Sv.Ivan n/p</Postaja><Termin>12.6</Termin><Termin/><Termin/></Podatci>
  <Podatci><Postaja autom="1">Dubrovnik</Postaja><Termin/><Termin>15.4</Termin><Termin>15.5</Termin></Podatci>
  <Podatci><Postaja autom="0">Pula</Postaja><Termin /><Termin>0.0</Termin><Termin /></Podatci>
  <Podatci><Postaja autom="0">Split</Postaja><Termin/><Termin/><Termin/></Podatci>
  <Podatci><Postaja autom="1">Zadar*</Postaja><Termin>13.4</Termin><Termin/><Termin/></Podatci>
</Temperature_mora>`

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetModules()
})

it('keeps empty columns and genuine zeroes, skips missing and unverified stations', () => {
  const readings = parseSeaObservations(xml, now)
  expect([...readings.keys()]).toEqual(['rovinj', 'dubrovnik', 'pula'])
  expect(readings.get('rovinj')).toEqual({ station: 'Rovinj-Sv.Ivan n/p', measuredAt: '2026-12-31T06:00:00.000Z', temperature: 12.6 })
  expect(readings.get('pula')).toMatchObject({ temperature: 0, measuredAt: '2026-12-31T12:00:00.000Z' })
  expect(readings.get('dubrovnik')?.temperature).toBe(15.5)
  expect(recentObservation(readings, 'dubrovnik', now + 86_400_000)).toBeNull()
})

it('uses summer time, ignores future readings and rejects truncated XML', () => {
  const summer = xml.replace('31.12.', '31.07.')
  expect(parseSeaObservations(summer, Date.parse('2026-07-31T13:00Z')).get('dubrovnik')).toMatchObject({
    measuredAt: '2026-07-31T11:00:00.000Z', temperature: 15.4,
  })
  expect(() => parseSeaObservations(xml.slice(0, -2), now)).toThrow()
})

const model = () => Response.json([{ current: { sea_surface_temperature: 13.8 } }])
const location = { lat: '45.081', lon: '13.639' }

it('retains the forecast, identifies the measured value, and reuses a single download', async () => {
  const { default: handler } = await import('../../handlers/marine')
  const { marineObservations } = await import('./marineObservations')
  vi.spyOn(Date, 'now').mockReturnValue(now)
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(xml)).mockResolvedValueOnce(model())
  vi.stubGlobal('fetch', fetcher)
  await marineObservations.refreshAhead()
  const { body } = await runLegacyHandler(handler, location)
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(body).toMatchObject({ nearest: { temperature: 13.8, observation: { temperature: 12.6 } } })
  const html = renderToStaticMarkup(<MarinePanel data={body} loading={false} error={null} />)
  for (const label of ['Model', '13,8 °C', 'Naměřeno', '12,6 °C', 'Rovinj-Sv.Ivan n/p', '7:00', 'DHMZ', 'Open Licence RH']) {
    expect(html).toContain(label)
  }
})

it('serves the model immediately while the observation feed is unavailable', async () => {
  const { default: handler } = await import('../../handlers/marine')
  let finish: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  const fetcher = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(model())
  vi.stubGlobal('fetch', fetcher)
  const { body } = await runLegacyHandler(handler, location)
  finish(new Response(null, { status: 503 }))
  expect(body).toMatchObject({ nearest: { temperature: 13.8 }, observationAttribution: null })
  expect(body).not.toHaveProperty('nearest.observation')
})
