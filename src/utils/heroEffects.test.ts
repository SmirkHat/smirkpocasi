import { describe, expect, it } from 'vitest'
import { heroEffects, photoFilter } from './heroEffects'

describe('the sky over the aerial photo', () => {
  it('has nothing in a clear calm sky or an unknown one', () => {
    for (const code of [0, null, undefined]) expect(heroEffects({ code, windSpeed: 5 })).toMatchObject({ cover: 0, fog: 0, rain: 0, snow: 0, gusts: 0 })
  })

  it('never mixes rain with snow and follows the strength', () => {
    const at = (code: number) => heroEffects({ code })
    expect(at(65).rain).toBeGreaterThan(at(61).rain)
    expect(at(75).snow).toBeGreaterThan(at(71).snow)
    expect(at(63).snow).toBe(0)
    expect(at(86).rain).toBe(0)
    expect(at(95)).toMatchObject({ storm: 1 })
    expect(at(95).rain).toBeGreaterThan(0)
  })

  it('moves everything where the wind blows, with north at the top', () => {
    const west = heroEffects({ code: 3, windSpeed: 30, windDirection: 270 })
    expect(west.windX).toBeCloseTo(30)
    expect(west.windY).toBeCloseTo(0)
    expect(heroEffects({ code: 3, windSpeed: 30, windDirection: 0 }).windY).toBeCloseTo(30)
  })

  it('draws the wind only when it blows, and stops growing in a gale', () => {
    expect(heroEffects({ code: 3, windSpeed: 19 }).gusts).toBe(0)
    expect(heroEffects({ code: 0, windSpeed: 20 }).gusts).toBeGreaterThan(0)
    expect(heroEffects({ code: 63, windSpeed: 200 })).toEqual(heroEffects({ code: 63, windSpeed: 70 }))
  })
})

describe('the sky as it was seen', () => {
  it('goes before the forecast', () => {
    const seen = { cover: 0.1, falling: 0, flashes: false }
    expect(heroEffects({ code: 95, seen })).toMatchObject({ rain: 0, storm: 0 })
    expect(heroEffects({ code: 0, seen: { ...seen, cover: 0.8 } }).cover).toBeCloseTo(0.4)
    expect(heroEffects({ code: 3, temperature: 12, seen: { ...seen, falling: 0.5 } })).toMatchObject({ rain: 0.5, snow: 0 })
    expect(heroEffects({ code: 3, temperature: -4, seen: { ...seen, falling: 0.5 } })).toMatchObject({ rain: 0, snow: 0.5, frozen: 1 })
  })

  it('leaves to the forecast what nobody sees', () => {
    const seen = { cover: null, falling: null, flashes: null }
    expect(heroEffects({ code: 63, seen })).toEqual(heroEffects({ code: 63 }))
    expect(heroEffects({ code: 3, cloudCover: 100, seen }).cover).toBeGreaterThan(heroEffects({ code: 3, cloudCover: 40, seen }).cover)
  })
})

describe('the light on the aerial photo', () => {
  const day = { sunrise: 480, sunset: 960 }
  const at = (minutes: number, code = 0) => heroEffects({ code, minutes, ...day })
  const part = (name: string, effects: ReturnType<typeof at>) => Number(photoFilter(effects).match(new RegExp(`${name}\\(([\\d.]+)`))?.[1] ?? 0)

  it('follows the sun from the east over the south to the west', () => {
    expect(at(500).sunX).toBeGreaterThan(0.9)
    expect(at(720)).toMatchObject({ sunX: 0, sunY: 1, golden: 0, day: 1, sun: 1 })
    expect(at(940).sunX).toBeLessThan(-0.9)
    expect(at(940).golden).toBeGreaterThan(0.5)
  })

  it('gets dark slowly, and stays dark over midnight', () => {
    expect(at(950).day).toBeGreaterThan(at(970).day)
    for (const minutes of [0, 300, 1100, 1439]) expect(at(minutes)).toMatchObject({ day: 0, sun: 0 })
    expect(heroEffects({ code: 0, minutes: 10, sunrise: 180, sunset: 1500 }).day).toBeGreaterThan(0)
  })

  it('glares on a hot sunny day only', () => {
    const noon = (code: number, temperature: number) => heroEffects({ code, temperature, minutes: 720, ...day })
    expect(part('brightness', noon(0, 40))).toBeGreaterThan(part('brightness', noon(0, 10)))
    expect(part('saturate', noon(0, 40))).toBeGreaterThan(part('saturate', noon(0, 10)))
    expect(noon(3, 40).heat).toBeLessThan(0.1)
    expect(heroEffects({ code: 0, temperature: 30, minutes: 0, ...day }).heat).toBe(0)
  })

  it('takes brightness and colour away under clouds and at night, and softens fog', () => {
    for (const name of ['brightness', 'saturate']) {
      expect(part(name, at(720, 2))).toBeLessThan(part(name, at(720)))
      expect(part(name, at(720, 3))).toBeLessThan(part(name, at(720, 2)))
      expect(part(name, at(0))).toBeLessThan(part(name, at(720, 3)))
    }
    expect(part('blur', at(720))).toBe(0)
    expect(part('blur', at(720, 45))).toBeGreaterThan(part('blur', at(720, 65)))
  })
})
