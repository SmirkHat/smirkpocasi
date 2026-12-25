import { describe, expect, it } from 'vitest'
import type { Lightning } from '../config/lightning'
import { coverageOf, distanceWords, flashesAt, isInLightningArea, isLightningCurrent, latestFlashNear, thinOut } from './lightning'

const at = (clock: string) => Date.parse(`2026-07-17T${clock}:00Z`)
const PRAHA = { lat: 50.075, lon: 14.438 }
/** One flash per picture; a degree of latitude is 111 km. */
const lightning = (...pictures: [string, number][]): Lightning => ({
  newestMs: at('18:15'),
  gaps: [],
  pictures: pictures.map(([start, northDegrees]) => ({ startMs: at(start), flashes: [[PRAHA.lat + northDegrees, PRAHA.lon]] })),
})

describe('flashes on the timeline', () => {
  const list = lightning(['17:50', 1], ['18:05', 1], ['18:15', 1])

  it('appear once their five minutes are over and fade in steps', () => {
    const opacities = (clock: string) => flashesAt(list, at(clock)).map(({ opacity }) => opacity)
    expect(opacities('18:10')).toEqual([1, 0.55])
    expect(opacities('18:20')).toEqual([1, 0.55, 0.25])
    expect(opacities('17:50')).toEqual([])
    expect(opacities('18:55')).toEqual([])
  })

  it('are known only for the last hour', () => {
    expect(['17:10', '17:20', '18:25', '18:40'].map((clock) => coverageOf(list, at(clock)))).toEqual(['none', 'all', 'all', 'none'])
  })

  it('are not known where a picture could not be loaded', () => {
    const withGap = { ...list, gaps: [at('18:00')] }
    expect(['18:00', '18:10', '18:20'].map((clock) => coverageOf(withGap, at(clock)))).toEqual(['all', 'part', 'all'])
  })

  it('give way to newer and stronger ones that are too close on the screen', () => {
    const points = [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 25, y: 0 }, { x: 25, y: 19 }]
    expect(thinOut(points, 20)).toEqual([{ x: 0, y: 0 }, { x: 25, y: 0 }])
  })

  it('are dropped when nothing newer came', () => {
    expect(isLightningCurrent(list, at('18:30'))).toBe(true)
    expect(isLightningCurrent(list, at('18:51'))).toBe(false)
    expect(isLightningCurrent(null, at('18:30'))).toBe(false)
  })
})

describe('the flash that is worth a sentence', () => {
  it('is the closest of the latest ten minutes', () => {
    const near = latestFlashNear(lightning(['18:00', 0.05], ['18:10', 0.2], ['18:15', 0.7]), PRAHA, at('18:28'))
    expect(near?.startMs).toBe(at('18:10'))
    expect(near?.km).toBeCloseTo(22, 0)
  })

  it('is not an old or a distant one', () => {
    expect(latestFlashNear(lightning(['17:55', 0.1]), PRAHA, at('18:28'))).toBeNull()
    expect(latestFlashNear(lightning(['18:15', 1.2]), PRAHA, at('18:28'))).toBeNull()
    expect(latestFlashNear(lightning(), PRAHA, at('18:28'))).toBeNull()
  })

  it('is described no finer than the satellite sees', () => {
    expect([3, 14.9, 15, 24, 26, 88].map(distanceWords)).toEqual([
      'asi do 10 km odsud', 'asi do 10 km odsud', 'asi 20 km odsud', 'asi 20 km odsud', 'asi 30 km odsud', 'asi 90 km odsud',
    ])
  })
})

it('knows where the satellite picture ends', () => {
  expect(isInLightningArea(PRAHA)).toBe(true)
  expect(isInLightningArea({ lat: 48.72, lon: 21.26 })).toBe(true)
  expect(isInLightningArea({ lat: 40.7, lon: -74 })).toBe(false)
})
