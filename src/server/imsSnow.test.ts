import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { imsCell, parseImsGrid, readImsSnow } from './imsSnow'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function emptyGrid(fill = '2') {
  return Array.from({ length: 1024 }, () => fill.repeat(1024))
}

describe('IMS snow grid', () => {
  it('maps Northern Hemisphere coordinates onto expected polar-stereographic cells', () => {
    expect(imsCell(50.08, 14.44)).toEqual({ row: 526, col: 692 })
    expect(imsCell(59.91, 10.75)).toEqual({ row: 513, col: 646 })
  })

  it('skips header lines and parses land and snow values while ignoring water', () => {
    const rows = emptyGrid('2')
    const oslo = imsCell(59.91, 10.75)
    rows[oslo.row] = rows[oslo.row].slice(0, oslo.col) + '4' + rows[oslo.row].slice(oslo.col + 1)
    const sea = imsCell(56, 3)
    rows[sea.row] = rows[sea.row].slice(0, sea.col) + '1' + rows[sea.row].slice(sea.col + 1)
    const text = ['Header line', '---', ...rows].join('\n')
    const grid = parseImsGrid(text, '2026-12-31')
    expect(grid).not.toBeNull()
    expect(readImsSnow(grid!, 59.91, 10.75)).toEqual({ date: '2026-12-31', covered: true, resolutionKm: 24 })
    expect(readImsSnow(grid!, 50.08, 14.44)).toEqual({ date: '2026-12-31', covered: false, resolutionKm: 24 })
    expect(readImsSnow(grid!, 56, 3)).toBeNull()
  })

  it('falls back across the year boundary and skips Czechia and the tropics', async () => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-01T08:00:00Z'))
    const rows = emptyGrid('4')
    const payload = gzipSync(Buffer.from(['IMS header', ...rows].join('\n')))
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('2026/ims2026365') ? new Response(payload, { status: 200 }) : new Response(null, { status: 404 }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const { imsSnowAt } = await import('./imsSnow')
    expect(await imsSnowAt(50.08, 14.44)).toBeNull()
    expect(await imsSnowAt(10, 14)).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await imsSnowAt(59.91, 10.75)).toEqual({ date: '2026-12-31', covered: true, resolutionKm: 24 })
  })
})
