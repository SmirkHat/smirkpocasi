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
    expect(html.replace(/<[^>]*>/g, '')).toBe('Výstrahy ČHMÚ se teď nepodařilo načíst.')
    expect(html).toContain('href="https://vystrahy-cr.chmi.cz/"')
  })

  it('take no space, so nothing below them moves', () => {
    expect(html).toMatch(/^<div class="[^"]*\bh-0\b/)
  })
})

it('is silent on a quiet day', () => {
  expect(banner({ warnings: [] }).html).toBe('')
})

describe('the line of the warnings', () => {
  const at = (time: string) => `2026-12-${time}:00+01:00`
  const warning = (headline: string, onset: string, severity = 'Moderate') => ({ ...wind, id: headline, headline, severity, onset: at(onset), expires: at('25T13:00') })
  const read = (...warnings: Array<ReturnType<typeof warning>>) => banner({ warnings }).text.replaceAll('\u00a0', ' ')

  it('has the names in its title and the times beside the level', () => {
    expect(read(warning('Silný vítr', '24T12:00'))).toBe('Výstraha: Silný vítrnízký stupeň, do 25. 12. 13:00')
    expect(read(warning('Náledí', '25T01:00'))).toBe('Výstraha: Náledínízký stupeň, od zítřka 1:00')
    expect(read(warning('Náledí', '25T01:00'), warning('Silný vítr', '24T12:00'))).toBe('2 výstrahy: Silný vítr, Náledínízký stupeň, náledí od zítřka 1:00')
  })

  it('names the level of the worst one', () => {
    expect(read(warning('Silný vítr', '24T12:00'), warning('Silné sněžení', '24T12:00', 'Extreme'))).toBe('2 výstrahy: Silné sněžení, Silný vítrextrémní stupeň')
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
  const [, classes, times] = html.match(/<span class="([^"]*)">(nízký stupeň[^<]*)</)!
  expect(times).toContain('závěje od soboty 1:00')
  expect(classes).not.toMatch(/line-clamp|truncate|overflow/)
})

it('keeps each date of a warning on one line', () => {
  const { text } = banner({ warnings: [{ ...wind, onset: '2026-12-24T12:00:00Z', expires: '2026-12-25T12:00:00Z' } as typeof wind] })
  expect(text).toMatch(/do 25\.\u00a012\.\u00a0\d+:00$/)
})
