import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Lightning } from '../config/lightning'
import { LightningLegend } from './LightningLegend'

const NEWEST = Date.parse('2026-12-25T13:05:00Z')
const FLASH = { startMs: NEWEST, flashes: [[50, 14]] as [number, number][] }
const seen = (pictures: Lightning['pictures'] = [], gaps: number[] = []): Lightning => ({ newestMs: NEWEST, pictures, gaps })

function legend(state: { lightning?: Lightning | null; isMissing?: boolean; isOn?: boolean; wasAsked?: boolean }) {
  return renderToStaticMarkup(
    <LightningLegend lightning={null} isMissing={false} isOn wasAsked={false} onToggle={() => {}} timeMs={NEWEST + 600_000} timeZone="Europe/Prague" {...state} />,
  )
}
const words = (markup: string) => markup.replace(/<[^>]+>/g, '')

describe('the lightning button after a press on a day without lightning', () => {
  // Off, pressed, loading, loaded: what one visitor sees in turn.
  const steps = [
    legend({ isOn: false }),
    legend({ wasAsked: true }),
    legend({ wasAsked: true, lightning: seen() }),
    legend({ wasAsked: true, isMissing: true }),
    legend({ wasAsked: true, isOn: false }),
  ]

  it('stays the same element, so that it keeps the focus', () => {
    for (const markup of steps) expect(markup).toMatch(/^<button [^>]*>.*<\/button>$/)
  })

  it('says what the satellite saw and in which hour, never that there was no lightning', () => {
    expect(words(steps[2])).toBe('družice mezi 13:10 a 14:10 žádný blesk nezachytila')
    for (const markup of steps) expect(words(markup)).not.toMatch(/bez blesků|žádné blesky|nebyl|není/)
  })

  it('does not answer for pictures it could not load', () => {
    expect(words(legend({ wasAsked: true, lightning: seen([], [NEWEST - 600_000]) }))).toBe('blesky: část snímků chybí')
    expect(words(steps[1])).toBe('načítání blesků…')
    expect(words(steps[3])).toBe('blesky teď nejsou k dispozici')
  })
})

describe('the lightning button without a press', () => {
  it('is not there when there is nothing to show', () => {
    expect(legend({ lightning: seen() })).toBe('')
    expect(legend({})).toBe('')
  })

  it('tells up to when the flashes on the map are known', () => {
    expect(words(legend({ lightning: seen([FLASH]) }))).toBe('blesky z družice do 14:10')
    expect(words(legend({ isMissing: true }))).toBe('blesky teď nejsou k dispozici')
  })
})
