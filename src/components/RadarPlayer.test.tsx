import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { RadarFrame } from '../utils/radarFrames'
import { RadarPlayer, hourMarks } from './RadarPlayer'

const START = Date.parse('2026-12-29T18:45:00Z')
const frame = (step: number, kind: RadarFrame['kind'] = 'history'): RadarFrame => ({
  id: String(step),
  source: 'chmi',
  kind,
  timeMs: START + step * 10 * 60 * 1000,
})
const FRAMES = [frame(0), frame(1), frame(2), frame(3, 'nowcast')]

function player(props: Partial<Parameters<typeof RadarPlayer>[0]>) {
  return renderToStaticMarkup(
    <RadarPlayer
      frames={FRAMES}
      index={2}
      observationIndex={2}
      statuses={['ready', 'failed', 'ready', 'ready']}
      playing={false}
      onPlayingChange={() => {}}
      onSelect={() => {}}
      clock={START + 24 * 60 * 1000}
      timeZone="Europe/Prague"
      failed={false}
      {...props}
    />,
  ).replace(/<[^>]+>/g, '|')
}

describe('the hours under the radar slider', () => {
  it('stand between two frames when none was taken on the hour', () => {
    expect(hourMarks(FRAMES, 'Europe/Prague')).toEqual([{ at: 1.5, label: '20:00' }])
  })

  it('are the hours of the place, also where they are not whole ones elsewhere', () => {
    expect(hourMarks([frame(0), frame(6)], 'Asia/Kathmandu')).toEqual([{ at: 0.5, label: '01:00' }])
    expect(hourMarks([])).toEqual([])
  })
})

describe('the radar player', () => {
  it('labels the picture that stays visible while another source loads', () => {
    expect(player({ choosing: true })).toContain('20:05||načítání…')
    expect(player({ visible: { ...frame(1), source: 'opera' }, statuses: ['ready', 'ready', 'loading', 'ready'] }))
      .toContain('19:55||načítání…')
  })

  it('says which moment is shown and how far from now it is', () => {
    expect(player({})).toContain('20:05||před 4 min')
    expect(player({ index: 3 })).toContain('20:15||výhled za 6 min')
    expect(player({ index: 1 })).toContain('19:55||nenačteno')
  })

  it('never lets an empty map pass for dry weather', () => {
    expect(player({ frames: [], index: 0 })).toContain('Načítání snímků radaru…')
    expect(player({ frames: [], index: 0, failed: true })).toContain('Mapa teď srážky neukazuje.')
  })
})
