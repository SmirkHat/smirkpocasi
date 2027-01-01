import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import CurrentDetails from './CurrentDetails'

const UNTIL = Date.parse('2026-12-24T13:00:00+01:00')
it('distinguishes weak aurora chances in Czechia from strong storms and hides expired observations', () => {
  const aurora = (kp: number, age = 0) => renderToString(
    <CurrentDetails timeZone="Europe/Prague" now={UNTIL} spaceWeather={{ kp, observedAt: new Date(UNTIL - age * 3600_000).toISOString() }} />,
  )
  expect(aurora(5)).toContain('jen výjimečně')
  expect(aurora(6.67)).toContain('jen výjimečně')
  expect(aurora(7)).toContain('nízko nad severní obzor')
  expect(aurora(7, 6)).not.toContain('Polární záře')
  expect(aurora(7, -1)).not.toContain('Polární záře')
})

it('shows only positive modelled contributions to particulate pollution', () => {
  const air = (dust: number, wildfirePm10: number) => renderToString(
    <CurrentDetails timeZone="Europe/Prague" now={UNTIL} aqi={{ aqi: 15, pm10: 12, dust, wildfirePm10 }} />,
  )
  expect(air(2, 0)).toContain('Minerální prach')
  expect(air(2, 0)).not.toContain('PM10 z požárů')
  expect(air(0, 3)).toContain('PM10 z požárů')
})

const measured = (mm: number, mayBeSnow = false) => ({ mm, until: UNTIL, mayBeSnow })

/** What the page says about today's rain and about the last 24 hours, as a visitor reads it. */
function rainTexts(rainToday: any, lastDayMm: number | null = null) {
  const html = renderToString(
    <CurrentDetails
      rainToday={rainToday}
      rainLastDay={lastDayMm === null ? null : { mm: lastDayMm, until: UNTIL }}
      timeZone="Europe/Prague"
      now={UNTIL + 25 * 60_000}
    />,
  )
  const lines = html.replace(/<!-- -->/g, '').split(/<\/?(?:div|dt|dd|dl|span)[^>]*>/).filter(Boolean)
  const lastDay = lines.indexOf('Srážky za posledních 24 hodin')
  return { today: lines.slice(lines.indexOf('Srážky dnes') + 1, lines.indexOf('Vlhkost')), lastDay: lastDay < 0 ? null : lines.slice(lastDay + 1) }
}

const CREDIT = 'měřil ČHMÚ radarem a srážkoměry'

it('says how much of the total has been measured and what fell in the last 24 hours', () => {
  expect(rainTexts({ total: 6.7, past: 6.3, measured: measured(6.2) }, 12.4)).toEqual({
    today: ['6,7 mm', 'asi 6,2 mm spadlo do 13:00'],
    lastDay: ['asi 12 mm', `do 13:00 ${CREDIT}`],
  })
})

it('calls dry hours almost dry, because the sums miss a drizzle', () => {
  expect(rainTexts({ total: 2.1, past: 0, measured: measured(0) }, 0)).toEqual({
    today: ['2,1 mm', 'do 13:00 téměř bez srážek'],
    lastDay: ['téměř žádné', `do 13:00 ${CREDIT}`],
  })
})

it('counts snow as water and says so', () => {
  expect(rainTexts({ total: 6.7, past: 6.3, measured: measured(6.2, true) }, 6.2).lastDay!.at(-1)).toBe(`do 13:00 ${CREDIT}, sníh přepočtený na vodu`)
})

it('credits today where a gap yesterday leaves no sum of 24 hours', () => {
  expect(rainTexts({ total: 6.7, past: 6.3, measured: measured(6.2) })).toEqual({ today: ['6,7 mm', 'asi 6,2 mm spadlo do 13:00', CREDIT], lastDay: null })
})

it('stays with the forecast where nothing is measured today', () => {
  expect(rainTexts({ total: 6.7, past: 6.6, measured: null })).toEqual({ today: ['6,7 mm', '6,6 mm už je za námi'], lastDay: null })
  // Just after midnight the last day is measured already.
  expect(rainTexts({ total: 6.7, past: 0, measured: null }, 3)).toEqual({ today: ['6,7 mm'], lastDay: ['asi 3 mm', `do 13:00 ${CREDIT}`] })
})

it('says in words when the sun does not set or does not rise', () => {
  const sun = (sunrise: number, sunset: number) =>
    renderToString(<CurrentDetails sunrise={sunrise} sunset={sunset} timeZone="Europe/Oslo" now={UNTIL} />).match(/Slunce<\/span>.*?<\/dd>/)![0].replace(/<[^>]+>/g, ' ')
  expect(sun(0, 1440)).toMatch(/nezapadá +polární den/)
  expect(sun(0, 0)).toMatch(/nevychází +polární noc/)
  expect(sun(177, 1442)).toMatch(/02:57–00:02 +východ a západ/)
})

it('counts down to the next solar event in the selected place', () => {
  const sun = (now: string) => renderToString(
    <CurrentDetails sunrise={480} sunset={960} timeZone="Europe/Prague" now={Date.parse(now)} />,
  )
  expect(sun('2026-12-24T05:30Z')).toContain('východ za 1 h 30 min')
  expect(sun('2026-12-24T07:00Z')).toContain('západ za 8 h')
  expect(sun('2026-12-24T14:59Z')).toContain('západ za 1 min')
  expect(sun('2026-12-24T15:00Z')).toContain('východ a západ')
})
