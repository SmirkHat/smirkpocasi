import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { decodeAnyPng } from './radarImage'

function chunk(type: string, body: number[] | Uint8Array) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length)
  return Buffer.concat([length, Buffer.from(type, 'latin1'), Buffer.from(body), Buffer.alloc(4)])
}

const png = (width: number, height: number, depth: number, colorType: number, rows: number[], ...extra: Buffer[]) =>
  Buffer.concat([Buffer.alloc(8), chunk('IHDR', [0, 0, 0, width, 0, 0, 0, height, depth, colorType, 0, 0, 0]), ...extra, chunk('IDAT', deflateSync(Buffer.from(rows)))])

describe('any PNG of a map server', () => {
  it('reads a palette of two colours packed into bits, with its transparency', () => {
    const file = png(3, 1, 1, 3, [0, 0b01000000], chunk('PLTE', [0, 0, 0, 200, 100, 50]), chunk('tRNS', [0]))
    expect([...decodeAnyPng(file, { width: 3, height: 1 })]).toEqual([0, 0, 0, 0, 200, 100, 50, 255, 0, 0, 0, 0])
  })

  it('reads grey with alpha and plain RGB', () => {
    expect([...decodeAnyPng(png(1, 1, 8, 4, [0, 90, 128]), { width: 1, height: 1 })]).toEqual([90, 90, 90, 128])
    expect([...decodeAnyPng(png(1, 1, 8, 2, [0, 1, 2, 3]), { width: 1, height: 1 })]).toEqual([1, 2, 3, 255])
  })

  it('refuses a picture of another size', () => {
    expect(() => decodeAnyPng(png(1, 1, 8, 2, [0, 1, 2, 3]), { width: 2, height: 1 })).toThrow()
  })
})
