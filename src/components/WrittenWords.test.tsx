import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { WrittenWords } from './WrittenWords'

const day = {
  place: 'pro Plzeňský kraj',
  issuedAt: '2026-12-31T09:43:00Z',
  from: '2026-12-31T11:00:00Z',
  to: '2026-12-31T21:00:00Z',
  headline: 'Deštivo',
  text: 'Odpoledne bude pršet.',
}
const night = {
  ...day,
  from: day.to,
  to: '2027-01-01T06:00:00Z',
  headline: 'Na horách sněžení',
  text: 'Nad 500 m může sněžit.',
}

it('keeps both periods of a regional bulletin under one source and issue time', () => {
  const html = renderToStaticMarkup(<WrittenWords words={[day, night]} />)
  expect(html.match(/<summary\b/g)).toHaveLength(1)
  expect(html).toContain('ČHMÚ pro Plzeňský kraj')
  expect(html).toContain('31. 12. 10:43')
  expect(html).toContain('Přes den · Deštivo')
  expect(html).toContain('V noci · Na horách sněžení')
  expect(html).toContain(day.text)
  expect(html).toContain(night.text)
})

it('keeps separate attributions for different issues and leaves no empty row', () => {
  const html = renderToStaticMarkup(<WrittenWords words={[day, { ...night, issuedAt: night.from }]} />)
  expect(html.match(/<summary\b/g)).toHaveLength(2)
  expect(renderToStaticMarkup(<WrittenWords words={[]} />)).toBe('')
})
