import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { decodePalettePng, decodeRgbaPng, readTar } from './radarImage'
import { palettePng, rgbaPng, tar } from './radarPicture.testing'

function tarHeader(name: string, size: string) {
  const header = Buffer.alloc(512)
  header.write(name, 0)
  header.write(size, 124)
  return header
}

/** A PNG whose header promises `width` x `height` and whose data unpack to `bytes` zeros. */
function promising(width: number, height: number, bytes: number) {
  const png = Buffer.from(palettePng(() => 0, { width: 1, height: 1 }))
  png.writeUInt32BE(width, 16)
  png.writeUInt32BE(height, 20)
  const start = png.indexOf('IDAT') - 4
  const data = deflateSync(Buffer.alloc(bytes))
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  return Buffer.concat([png.subarray(0, start), length, Buffer.from('IDAT'), data, Buffer.alloc(4)])
}

describe('decodePalettePng', () => {
  it('reads every PNG row filter', () => {
    const at = (col: number, row: number) => (col * 7 + row * row * 3) % 16
    const { pixels } = decodePalettePng(palettePng(at, { width: 40, height: 25 }), { width: 40, height: 25 })
    expect([...pixels]).toEqual(Array.from({ length: 1000 }, (_, index) => at(index % 40, Math.floor(index / 40))))
  })

  it('stops unpacking at the size of the picture', () => {
    const file = promising(680, 460, 50 * 2 ** 20)
    expect(file.length).toBeLessThan(100_000)
    // zlib's own refusal: a check of the finished data would come after the memory is gone.
    expect(() => decodePalettePng(file, { width: 680, height: 460 })).toThrow(/larger than/)
  })

  it('does not believe a header that promises a giant picture', () => {
    expect(() => decodePalettePng(promising(100_000, 100_000, 10), { width: 680, height: 460 })).toThrow('size')
  })
})

describe('decodeRgbaPng', () => {
  const at = (col: number, row: number) => [col * 7, row * 11, (col + row) * 5, col % 2 ? 255 : 0].map((value) => value % 256)

  it('reads every PNG row filter with four bytes per pixel', () => {
    const size = { width: 30, height: 15 }
    const expected = Array.from({ length: 450 }, (_, index) => at(index % 30, Math.floor(index / 30))).flat()
    expect([...decodeRgbaPng(rgbaPng(at, size), size)]).toEqual(expected)
  })

  it('refuses a picture of another kind', () => {
    const size = { width: 4, height: 4 }
    expect(() => decodeRgbaPng(palettePng(() => 0, size), size)).toThrow('kind')
  })
})

describe('readTar', () => {
  it('finds files by their base name and refuses a cut archive', () => {
    const archive = tar({ 'a/one.png': Buffer.from('first'), 'a/two.png': Buffer.alloc(700, 7) })
    const files = readTar(archive)
    expect([...files.keys()]).toEqual(['one.png', 'two.png'])
    expect(Buffer.from(files.get('one.png')!).toString()).toBe('first')
    expect(files.get('two.png')).toHaveLength(700)
    expect(() => readTar(archive.subarray(0, 1700))).toThrow('Damaged tar')
  })

  // Reading it used to step back to the first file for ever, which froze the whole API.
  it('refuses a file of negative size', () => {
    const archive = Buffer.concat([tarHeader('a.png', '0'), tarHeader('b.png', '-2000'), Buffer.alloc(1024)])
    expect(() => readTar(archive)).toThrow('Damaged tar')
  })
})
