import { describe, expect, it } from 'vitest'
import { heroEffects } from './heroEffects'
import { heroGrade } from './heroGrade'

const times = { sunrise: 480, sunset: 960 }
const grade = (input: Parameters<typeof heroEffects>[0]) => {
  const colors = heroGrade(heroEffects({ minutes: 720, ...times, ...input }))
  const [lights, shadows] = Object.values(colors).map((color) => color.match(/\d+/g)!.map(Number))
  return { lights, shadows }
}

describe('the colours of the aerial photo', () => {
  it('are cold in frost, warm in heat and plain in between', () => {
    const [frost, mild, heat] = [-12, 12, 36].map((temperature) => grade({ code: 0, temperature }).lights)
    expect(frost[2]).toBeGreaterThan(frost[0] + 30)
    expect(heat[0]).toBeGreaterThan(heat[2] + 30)
    expect(mild).toEqual([255, 255, 255])
  })

  it('turn gold at sunset, even in winter, and blue at night, even in summer', () => {
    const sunset = grade({ code: 0, temperature: -5, minutes: 925 })
    expect(sunset.lights[0]).toBeGreaterThan(sunset.lights[2])
    const night = grade({ code: 0, temperature: 30, minutes: 0 })
    expect(night.lights[2]).toBeGreaterThan(night.lights[0] + 50)
  })

  it('tell rain, storm and fog apart', () => {
    const looks = [63, 95, 45].map((code) => JSON.stringify(grade({ code, temperature: 14 })))
    expect(new Set(looks).size).toBe(3)
  })
})
