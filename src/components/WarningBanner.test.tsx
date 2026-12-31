import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import WarningBanner, { MissingWarnings } from './WarningBanner'

const NOW = Date.parse('2026-12-24T18:00:00+01:00')

const wind = { id: 'wind', headline: 'Silný vítr', severity: 'Moderate', areas: [] }

function banner(props: { warnings: Array<typeof wind> }) {
  const html = renderToString(<WarningBanner now={NOW} attribution={null} {...props} />)
  return { html, text: html.replace(/<[^>]*>/g, '') }
}

describe('warnings that could not be loaded', () => {
  const html = renderToString(<MissingWarnings />)

  it('are said to be missing, with a link to the official page', () => {
    expect(html.replace(/<[^>]*>/g, '')).toBe('Výstrahy ČHMÚ se teď nepodařilo načíst')
    expect(html).toContain('href="https://vystrahy-cr.chmi.cz/"')
  })
})

it('is silent on a quiet day', () => {
  expect(banner({ warnings: [] }).html).toBe('')
})

describe('the warning list', () => {
  const at = (time: string) => `2026-12-${time}:00+01:00`
  const warning = (headline: string, onset: string, severity = 'Moderate') => ({ ...wind, id: headline, headline, severity, onset: at(onset), expires: at('25T13:00') })
  const read = (...warnings: Array<ReturnType<typeof warning>>) => banner({ warnings }).text.replaceAll('\u00a0', ' ')

  it('pairs each warning with its own start or expiry without repeating the names', () => {
    const current = warning('Silný vítr', '24T12:00')
    const upcoming = warning('Náledí', '25T01:00')
    expect(read(current)).toBe('Silný vítrNízký stupeň · do 25. 12. 13:00')
    expect(read(upcoming)).toBe('NáledíNízký stupeň · zítra od 1:00')
    expect(read(upcoming, current)).toBe(read(current) + read(upcoming))
  })

  it('puts the most severe warning first and names both levels', () => {
    const text = read(warning('Silný vítr', '24T12:00'), warning('Silné sněžení', '25T01:00', 'Extreme'))
    expect(text).toBe('Silné sněženíExtrémní stupeň · zítra od 1:00Silný vítrNízký stupeň · do 25. 12. 13:00')
  })

  it('gives each row its own detail action and keeps long texts out of the forecast', () => {
    const snow = { ...warning('Sněžení', '24T19:00'), description: 'Popis jevu', instruction: 'Doporučení' }
    const { html } = banner({ warnings: [wind, snow] })
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(2)
    expect(html).toContain('data-warning="wind"')
    expect(html).toContain('data-warning="Sněžení"')
    expect(html).not.toMatch(/<dialog|Popis jevu|Doporučení/)
  })
})

it('never cuts off when a warning starts', () => {
  const coming = (headline: string, onset: string) => ({ ...wind, id: headline, headline, onset, expires: '2026-12-27T12:00:00+01:00' })
  const { html } = banner({
    warnings: [
      coming('Extrémně silné sněžení a závěje', '2026-12-26T01:00:00+01:00'),
      coming('Velmi silný vítr', '2026-12-25T20:00:00+01:00'),
      coming('Náledí', '2026-12-25T02:00:00+01:00'),
    ],
  })
  const times = [...html.matchAll(/<span class="([^"]*)">(Nízký stupeň[^<]*)</g)]
  expect(times.map((match) => match[2])).toEqual(['Nízký stupeň · zítra od 2:00', 'Nízký stupeň · zítra od 20:00', 'Nízký stupeň · v sobotu od 1:00'])
  for (const [, classes] of times) expect(classes).not.toMatch(/line-clamp|truncate|overflow/)
})

it('keeps each date of a warning on one line', () => {
  const { text } = banner({ warnings: [{ ...wind, onset: '2026-12-24T12:00:00Z', expires: '2026-12-25T12:00:00Z' } as typeof wind] })
  expect(text).toMatch(/do 25\.\u00a012\.\u00a0\d+:00$/)
})
