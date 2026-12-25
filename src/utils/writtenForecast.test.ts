import { describe, expect, it } from 'vitest'
import { isAboutNight, wordsForDay, type WrittenForecast } from './writtenForecast'

const words = (headline: string, from: string, to: string): WrittenForecast => ({ place: 'pro Prahu', from, to, issuedAt: from, headline, text: '' })
const day = words('den', '2026-12-24T11:00:00Z', '2026-12-24T21:00:00Z')
const night = words('noc', '2026-12-24T17:00:00Z', '2026-12-25T06:00:00Z')
const tomorrow = words('zítra', '2026-12-25T06:00:00Z', '2026-12-25T23:00:00Z')
const all = [day, night, tomorrow]
const shown = (date: string, now: string) => wordsForDay(all, date, Date.parse(now)).map(({ headline }) => headline)

describe('wordsForDay', () => {
  it('puts the coming night under today and the day after it under tomorrow', () => {
    expect(shown('2026-12-24', '2026-12-24T12:00:00Z')).toEqual(['den', 'noc'])
    expect(shown('2026-12-25', '2026-12-24T12:00:00Z')).toEqual(['zítra'])
    expect(shown('2026-12-26', '2026-12-24T12:00:00Z')).toEqual([])
  })

  it('leaves the day once the night has started', () => {
    expect(shown('2026-12-24', '2026-12-24T18:00:00Z')).toEqual(['noc'])
  })

  it('moves the night to the new day after midnight', () => {
    expect(shown('2026-12-25', '2026-12-25T01:00:00Z')).toEqual(['noc', 'zítra'])
    expect(shown('2026-12-25', '2026-12-25T07:00:00Z')).toEqual(['zítra'])
    expect(shown('2026-12-25', '2026-12-25T23:30:00Z')).toEqual([])
  })

  it('knows a night by the midnight inside it', () => {
    expect(all.map(isAboutNight)).toEqual([false, true, false])
  })
})
