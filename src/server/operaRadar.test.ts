import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { operaRadar } from '../../handlers/opera-radar'
import { inOperaGrid, operaLookup } from '../utils/operaRadar'
import { framesFromCatalog } from '../utils/radarFrames'
import { DBZ_OFFSET, NO_DATA } from '../utils/radarPixels'
import { worldPixel } from '../utils/radarTiles'
import { operaLevels, operaRanges, operaStamp, operaTimes } from './operaRadar'

describe('OPERA CIRRUS', () => {
  it('uses the end of the observation window across UTC midnight and ignores other products', () => {
    const start = Date.parse('2026-12-31T23:55:00Z')
    const end = start + 300_000
    const xml = `
      <Key>2026/12/31/OPERA/COMP/OPERA@20261231T2350@0@DBZH.tiff</Key>
      <Key>2026/12/31/OPERA/COMP/OPERA@20261231T2355@0@DBZH.tiff</Key>
      <Key>2027/01/01/OPERA/COMP/OPERA@20270101T0000@0@DBZH.h5</Key>
      <Key>2027/01/01/OPERA/COMP/OPERA@20270101T0000@0@RATE.tiff</Key>
      <Key>2027/01/01/OPERA/COMP/OPERA@20270101T0000@0@DBZH.tiff</Key>`
    const times = operaTimes(xml, start, end)
    expect(times).toEqual([start, end])
    expect(operaStamp(end)).toBe('20270101T0000')
    expect(framesFromCatalog('opera', { times }).map(({ timeMs, kind }) => [timeMs, kind]))
      .toEqual([[start, 'history'], [end, 'history']])
  })

  it('reads the tile arrays from the full-resolution IFD and rejects a different compression', () => {
    const header = new DataView(new ArrayBuffer(1024))
    header.setUint32(0, 0x002a4949, true)
    header.setUint32(4, 8, true)
    const tags = [[256, 3800], [257, 4400], [258, 0x200020], [259, 8], [277, 2], [284, 1],
      [317, 1], [322, 512], [323, 512], [324, 200], [325, 500], [339, 0x30003]]
    header.setUint16(8, tags.length, true)
    tags.forEach(([id, value], i) => {
      const at = 10 + i * 12
      header.setUint16(at, id, true)
      header.setUint16(at + 2, 4, true)
      header.setUint32(at + 4, 72, true)
      header.setUint32(at + 8, value, true)
    })
    header.setUint32(200 + 44 * 4, 3558717, true)
    header.setUint32(500 + 44 * 4, 221968, true)
    expect(operaRanges(header, 0)[44]).toEqual({ offset: 3558717, length: 221968 })
    header.setUint32(10 + 3 * 12 + 8, 1, true)
    expect(() => operaRanges(header, 0)).toThrow()
  })

  it('distinguishes undetect from missing data and reads reflectivity even at quality zero', () => {
    const data = Buffer.alloc(512 * 512 * 8)
    data.writeFloatLE(NaN, 0)
    data.writeFloatLE(-9999000, 8)
    data.writeFloatLE(14.5, 16)
    expect([...operaLevels(deflateSync(data)).slice(0, 3)]).toEqual([0, NO_DATA, 15 + DBZ_OFFSET])
    expect(() => operaLevels(deflateSync(data.subarray(0, 16)))).toThrow()
  })

  // Independent PROJ reference for ODIM's WGS84 LAEA. Web Mercator samples pixel centres.
  it.each([[49.82, 18.26, 2543, 2641], [50.08, 14.44, 2267, 2637]])(
    'projects %s N, %s E to the Czech tile within one native pixel', (lat, lon, col, row) => {
      expect(inOperaGrid(lat, lon)).toBe(true)
      const { x, y } = worldPixel({ lat, lon }, 7)
      const lookup = operaLookup({ zoom: 7, x: 0, y: 0, columns: 1, rows: 1 }, { left: x, right: x + 0.1, top: y, bottom: y + 0.1 })
      expect(lookup.tiles).toEqual([44])
      expect(lookup.grid([]).levels[0]).toBe(NO_DATA)
      const data: Uint8Array[] = []
      data[44] = new Uint8Array(512 ** 2)
      for (let r = row - 1; r <= row + 1; r++) {
        const at = r % 512 * 512 + col % 512
        data[44].fill(63, at - 1, at + 2)
      }
      expect(lookup.grid(data).levels[0]).toBe(63)
    },
  )

  it('rejects invalid addresses before fetching', async () => {
    expect(inOperaGrid(40, -74)).toBe(false)
    const time = Math.floor(Date.now() / 300_000) * 300_000
    for (const query of ['level=0&tile=72', 'level=3&tile=2', 'level=4&tile=0', 'level=0.1&tile=0']) {
      const response = await operaRadar(new Request(`https://test/api/opera-radar?time=${time}&${query}`))
      expect(response.status).toBe(400)
    }
  })
})
