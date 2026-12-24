import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RADAR_TILE_SIZE as TILE_SIZE } from '../config/radar'

type Pending = { url: string; signal: AbortSignal; answer: (ok?: boolean) => Promise<void>; drop: () => Promise<void> }
let pending: Pending[]
let createPictureLoader: typeof import('./radarPictures').createPictureLoader

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const request = (url: string) => ({ url, encoding: 'raw' as const })
const requests = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => request(`${prefix}${index}`))
const inFlight = () => pending.filter(({ signal }) => !signal.aborted).map(({ url }) => url)

beforeEach(async () => {
  vi.resetModules()
  pending = []
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
    pending.push({
      url,
      signal,
      answer: (ok = true) => { resolve(new Response('', { status: ok ? 200 : 503 })); return settle() },
      drop: () => { reject(new TypeError('Failed to fetch')); return settle() },
    })
  }))
  vi.stubGlobal('createImageBitmap', async () => ({ close() {} }))
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ canvas: {}, drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(TILE_SIZE ** 2 * 4) }) }),
    }),
  })
  ;({ createPictureLoader } = await import('./radarPictures'))
})

afterEach(() => vi.unstubAllGlobals())

describe('radar picture loader', () => {
  it('starts the shown picture at once and the rest eight at a time, in the order they will be played', async () => {
    const loader = createPictureLoader(() => {})
    loader.want(requests('now', 4), requests('later', 20))
    expect(inFlight().slice(0, 4)).toEqual(['now0', 'now1', 'now2', 'now3'])
    expect(inFlight()).toHaveLength(8)
    await pending[0].answer()
    expect(pending.at(-1).url).toBe('later4')
    expect(loader.isLoaded('now0')).toBe(true)
  })

  it('does not make the shown picture wait for the others', () => {
    const loader = createPictureLoader(() => {})
    loader.want([], requests('later', 20))
    loader.want([request('now')], requests('later', 20))
    expect(pending.at(-1).url).toBe('now')
  })

  it('cancels what is no longer wanted and does not count it as a failure', async () => {
    const loader = createPictureLoader(() => {})
    loader.want(requests('praha', 2), requests('preload', 6))
    loader.want(requests('brno', 2), [])
    await settle()
    expect(inFlight()).toEqual(['brno0', 'brno1'])
    expect(loader.hasFailed('praha0')).toBe(false)
  })

  it('tries a dropped connection once more, then reports the failure', async () => {
    const onSettled = vi.fn()
    const loader = createPictureLoader(onSettled)
    loader.want([request('tile')], [])
    await pending[0].drop()
    expect(pending).toHaveLength(2)
    expect(loader.hasFailed('tile')).toBe(false)
    await pending[1].drop()
    expect(loader.hasFailed('tile')).toBe(true)
    expect(onSettled).toHaveBeenCalledTimes(1)
  })

  it('keeps every wanted picture, however many there are, and drops the unwanted ones first', async () => {
    const loader = createPictureLoader(() => {})
    const load = async (list: ReturnType<typeof requests>) => {
      loader.want(list, [])
      await Promise.all(pending.splice(0).map(({ answer }) => answer()))
      await settle()
    }
    await load(requests('old', 100))
    await load(requests('wide', 400))
    expect(requests('wide', 400).every(({ url }) => loader.isLoaded(url))).toBe(true)
    expect(requests('old', 100).some(({ url }) => loader.isLoaded(url))).toBe(false)
    loader.want(requests('wide', 400), [])
    expect(pending).toHaveLength(0)
  })

  it('does not order a whole afternoon for a wall-sized map', async () => {
    const loader = createPictureLoader(() => {})
    loader.want([], requests('later', 500))
    for (let index = 0; index < pending.length; index += 1) await pending[index].answer()
    expect(pending).toHaveLength(96)
  })

  it('loads nothing twice, not even for another map', async () => {
    const first = createPictureLoader(() => {})
    first.want([request('tile')], [])
    await pending[0].answer()
    first.stop()
    createPictureLoader(() => {}).want([request('tile')], [])
    expect(pending).toHaveLength(1)
  })
})
