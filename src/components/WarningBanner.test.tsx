import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import WarningBanner from './WarningBanner'

const NOW = Date.parse('2026-12-24T18:00:00+01:00')

const wind = { id: 'wind', headline: 'Silný vítr', severity: 'Moderate', areas: [] }

function banner(props: { warnings: Array<typeof wind>; isMissing?: boolean }) {
  const html = renderToString(<WarningBanner now={NOW} attribution={null} {...props} />)
  return { html, text: html.replace(/<[^>]*>/g, '') }
}

describe('WarningBanner without an answer from ČHMÚ', () => {
  it('says that warnings could not be loaded and links the official page', () => {
    const { html, text } = banner({ warnings: [], isMissing: true })
    expect(text).toBe('Výstrahy ČHMÚ se teď nepodařilo načíst.')
    expect(html).toContain('href="https://vystrahy-cr.chmi.cz/"')
  })

  it('takes no space, so nothing below it moves', () => {
    expect(banner({ warnings: [], isMissing: true }).html).toMatch(/^<div class="[^"]*\bh-0\b/)
  })

  it('is silent on a quiet day and gives way to warnings', () => {
    expect(banner({ warnings: [] }).html).toBe('')
    expect(banner({ warnings: [wind], isMissing: true }).text).not.toContain('nepodařilo')
  })
})
