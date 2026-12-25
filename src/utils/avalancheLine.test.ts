import { describe, expect, it } from 'vitest'
import { avalancheLine, type AvalancheReport } from './avalancheLine'

const THURSDAY = Date.parse('2026-12-24T09:00:00Z')

describe('avalanche danger', () => {
  const report: AvalancheReport = {
    region: 'Krkonoše', url: 'https://www.horskasluzba.cz/', level: 2, text: 'Na hřebenech leží sníh.\r\nTendence je setrvalá.',
    publishedAt: '2026-12-24T07:28:00+01:00', validUntil: '2026-12-25T07:28:00+01:00',
  }

  it('names the level, the author and the time', () => {
    expect(avalancheLine(report, THURSDAY)?.text).toBe('Krkonoše: lavinový stupeň 2 z 5 (Horská služba, dnes v 7:28).')
  })

  it('keeps the words unchanged and apart, with the licence', () => {
    const details = avalancheLine(report, THURSDAY)?.details
    expect(details?.quote).toBe(report.text)
    expect(details?.rows).toEqual([{ name: '2. stupeň z 5', value: 'mírné' }])
    expect(details?.credit.text).toBe('Horská služba ČR, vydáno 24. 12. v 7:28, platí do 25. 12. v 7:28. Text beze změny, licence CC BY-SA 4.0 (creativecommons.org/licenses/by-sa/4.0)')
  })

  it('ends with its validity, also on a page that stays open', () => {
    expect(avalancheLine(report, Date.parse(report.validUntil))).toBeNull()
    expect(avalancheLine({ ...report, level: 0 }, THURSDAY)).toBeNull()
  })
})
