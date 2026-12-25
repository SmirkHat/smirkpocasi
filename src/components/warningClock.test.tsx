import { renderToString } from 'react-dom/server'
import { afterAll, expect, it, vi } from 'vitest'
import WarningBanner from './WarningBanner'

const deviceZone = vi.hoisted(() => {
  const before = process.env.TZ
  process.env.TZ = 'Europe/London'
  return before
})

afterAll(() => {
  if (deviceZone === undefined) delete process.env.TZ
  else process.env.TZ = deviceZone
})

// React draws the details only after a tap, which a server render cannot give.
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => react.useState(initial === false ? true : initial) }
})

const NOW = Date.parse('2026-12-24T18:00:00+01:00')
const read = (onset: string, expires: string) =>
  renderToString(<WarningBanner now={NOW} attribution={null} warnings={[{ id: 'ice', headline: 'Náledí', severity: 'Moderate', areas: [], onset, expires }]} />)
    .replace(/<[^>]*>/g, ' ')
    .replaceAll('\u00a0', ' ')

it('gives every time of a warning by the clock of Prague, wherever the device is', () => {
  expect(new Date(NOW).getHours()).toBe(17)

  const coming = read('2026-12-25T01:00:00+01:00', '2026-12-25T13:00:00+01:00')
  expect(coming).toContain('od zítřka 1:00')
  expect(coming).toContain('od 25. 12. 01:00 do 25. 12. 13:00')
  expect(read('2026-12-24T12:00:00+01:00', '2026-12-25T00:30:00+01:00')).toContain('nízký stupeň, do 25. 12. 00:30')
})
