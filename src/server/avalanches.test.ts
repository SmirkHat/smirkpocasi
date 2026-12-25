import { describe, expect, it } from 'vitest'
import { avalancheNear, readBulletins } from './avalanches'

const at = (time: string) => Date.parse(`2026-12-24T${time}:00Z`)
const STRAKONICE = { lat: 49.261, lon: 13.902, elevation: 393 }
const PEC = { lat: 50.694, lon: 15.733, elevation: 769 }

describe('avalanche bulletins', () => {
  const bulletin = (region: string, mainValue: string | undefined, published: string, text = 'Text Horské služby.\r\n') => ({
    regions: [{ regionID: region }],
    dangerRatings: [{ mainValue, validTimePeriod: 'all_day' }],
    publicationTime: `2026-12-24T${published}:00+01:00`,
    validTime: { endTime: `2026-12-25T${published}:00+01:00` },
    avalancheActivity: { comment: text },
  })
  const near = (place: typeof PEC, ...bulletins: ReturnType<typeof bulletin>[]) => avalancheNear(place, readBulletins({ bulletins }), at('11:00'))
  const VRCHLABI = { lat: 50.627, lon: 15.609, elevation: 477 }

  it('quotes the level in the mountains, whatever it is', () => {
    expect(near(PEC, bulletin('CZ-04', 'low', '07:28'))).toEqual({
      region: 'Krkonoše', url: expect.stringContaining('horskasluzba.cz'), level: 1, text: 'Text Horské služby.',
      publishedAt: '2026-12-24T07:28:00+01:00', validUntil: '2026-12-25T07:28:00+01:00',
    })
  })

  it('counts the corrected bulletin of the day, in any order', () => {
    const [first, corrected] = [bulletin('CZ-04', 'low', '07:38'), bulletin('CZ-04', 'moderate', '07:45')]
    expect(near(PEC, first, corrected)?.level).toBe(2)
    expect(near(PEC, corrected, first)?.level).toBe(2)
  })

  it('tells people below the mountains only from level 3 on', () => {
    expect(near(VRCHLABI, bulletin('CZ-04', 'moderate', '07:28'))).toBeNull()
    expect(near(VRCHLABI, bulletin('CZ-04', 'considerable', '07:28'))?.level).toBe(3)
  })

  it('does not count towns that only lie inside the official region', () => {
    const sumperk = { lat: 49.965, lon: 16.971, elevation: 315 }
    expect(near(sumperk, bulletin('CZ-06', 'low', '08:50'))).toBeNull()
  })

  it('counts places right behind the border of the map, like the summit of Sněžka', () => {
    const [snezka, spindlerovaBouda] = [{ lat: 50.736, lon: 15.7398, elevation: 1603 }, { lat: 50.7636, lon: 15.6332, elevation: 1198 }]
    for (const place of [snezka, spindlerovaBouda]) expect(near(place, bulletin('CZ-04', 'low', '07:28'))?.level).toBe(1)
    const jizerka = { lat: 50.8176, lon: 15.3339, elevation: 858 }
    expect(near(jizerka, bulletin('CZ-04', 'moderate', '07:28'))).toBeNull()
  })

  it('says nothing without a level, after the end of validity, far away and for Beskydy', () => {
    expect(near(PEC, bulletin('CZ-04', undefined, '07:28'))).toBeNull()
    expect(avalancheNear(PEC, readBulletins({ bulletins: [bulletin('CZ-04', 'high', '07:28')] }), Date.parse('2026-12-25T06:30:00Z'))).toBeNull()
    expect(near(STRAKONICE, bulletin('CZ-04', 'very_high', '07:28'))).toBeNull()
    expect(near({ lat: 49.546, lon: 18.447, elevation: 1322 }, bulletin('CZ-07', 'high', '08:50'))).toBeNull()
    expect(readBulletins(null)).toEqual({})
  })
})
