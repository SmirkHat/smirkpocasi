import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import SlovakBorder from './SlovakBorder'

const now = Date.parse('2026-12-31T14:35:00Z')
const rain = { name: 'Skalica', time: '2026-12-31T14:32:00Z', km: 7, mm: 0.04 }
const alert = {
  id: 'SI1', event: 'Moderate wind warning', district: 'SK206', area: 'Skalica', severity: 'Moderate',
  onset: '2026-12-31T12:00:00Z', expires: '2026-12-31T18:00:00Z',
}

it('keeps neighbouring warnings and gauge totals attributed to Slovakia', () => {
  const html = renderToString(<SlovakBorder report={{ rain, warnings: [alert] }} now={now} />)
  expect(html).toContain('Slovensko u hranic · SHMÚ')
  expect(html).toContain('EMMA_ID:SK206')
  expect(html).toContain('MeteoAlarm / EUMETNET')
  expect(html).toContain('CC BY 4.0')
  expect(html.replace(/<[^>]*>/g, '')).toContain('Skalica (7 km) · 0,04 mm za 5 minut do 15:32')
  expect(html).not.toContain('ČHMÚ')
})

it('hides expired information and distinguishes missing alerts from a quiet day', () => {
  expect(renderToString(<SlovakBorder report={null} now={now} />)).toBe('')
  const html = renderToString(<SlovakBorder report={{ rain, warnings: [alert] }} now={now + 86400000} />)
  expect(html).not.toContain('Skalica')
  expect(html).not.toContain('nepodařilo')
  expect(renderToString(<SlovakBorder report={{ rain, warnings: null }} now={now} />)).toContain('nepodařilo')
})
