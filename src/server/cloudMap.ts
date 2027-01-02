import { createDataset } from './dataset'
import { decodeAnyPng } from './radarImage'

/** Meteosat through EUMETSAT's map server, free under CC BY 4.0. */
const WMS = 'https://view.eumetsat.int/geoserver/wms'
const MINUTE_MS = 60_000
/** One block holds all of Czechia, so that its visitors share one download. */
const BLOCK = { lonFrom: 11.5, latFrom: 48, lonSize: 8, latSize: 3.5 }
const PIXEL_DEGREES = 0.015
/** The surroundings of a place at the edge of its block reach over it. */
const MARGIN = { lon: 1.5, lat: 0.21 }
const SIZE = {
  width: Math.round((BLOCK.lonSize + 2 * MARGIN.lon) / PIXEL_DEGREES),
  height: Math.round((BLOCK.latSize + 2 * MARGIN.lat) / PIXEL_DEGREES),
}
/** Further out the satellite looks too much from the side. */
const REACH = { lat: 62, lon: 55 }
const MAX_BLOCKS = 12

type CloudBlock = { west: number; north: number; cover: Uint8Array }

async function picture(layer: string, [west, south, east, north]: number[], signal: AbortSignal) {
  const query = new URLSearchParams({
    service: 'WMS', version: '1.3.0', request: 'GetMap', layers: layer, styles: '', crs: 'CRS:84',
    bbox: [west, south, east, north].join(','), width: String(SIZE.width), height: String(SIZE.height), format: 'image/png',
  })
  const response = await fetch(`${WMS}?${query}`, { signal })
  // Errors come with status 200, as XML.
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw new Error(`EUMETSAT ${response.status}`)
  return decodeAnyPng(new Uint8Array(await response.arrayBuffer()), SIZE)
}

/** In the infrared picture cold is bright. This much brighter than the clear ground is a dense cloud. */
const DENSE = 34
/** Fog and low cloud are as warm as the ground, so only the mask gives them away. */
const LEAST_CLOUD = 0.35
/** Without the mask's word, cold ground may be just a mountain. */
const DOUBTFUL = 0.35

/**
 * The mask knows cloud from ground but is coarse (3 x 5 km), the infrared picture sees gaps of a kilometre but not what
 * is cloud. Together they tell where the clouds are and how dense.
 */
export function cloudCover(mask: Uint8ClampedArray, infrared: Uint8ClampedArray) {
  // White is cloud, green is land and blue water without it.
  const isCloud = (pixel: number) => mask[pixel * 4] > 200 && mask[pixel * 4 + 2] > 200
  const count = mask.length / 4
  const clear: number[] = []
  const all: number[] = []
  for (let pixel = 0; pixel < count; pixel += 1) {
    all.push(infrared[pixel * 4])
    if (!isCloud(pixel)) clear.push(infrared[pixel * 4])
  }
  const isGroundSeen = clear.length > count * 0.005
  const sorted = (isGroundSeen ? clear : all).sort((a, b) => a - b)
  const ground = sorted[Math.floor(sorted.length * (isGroundSeen ? 0.5 : 0.02))]

  return Uint8Array.from({ length: count }, (_, pixel) => {
    const density = Math.min(Math.max((infrared[pixel * 4] - ground) / DENSE, 0), 1)
    return Math.round(255 * (isCloud(pixel) ? LEAST_CLOUD + (1 - LEAST_CLOUD) * density : DOUBTFUL * density))
  })
}

async function loadBlock(blockWest: number, blockSouth: number, signal: AbortSignal): Promise<CloudBlock> {
  const west = blockWest - MARGIN.lon
  const north = blockSouth + BLOCK.latSize + MARGIN.lat
  const box = [west, blockSouth - MARGIN.lat, blockWest + BLOCK.lonSize + MARGIN.lon, north]
  const [mask, infrared] = await Promise.all(['msg_fes:clm', 'mtg_fd:ir105_hrfi'].map((layer) => picture(layer, box, signal)))
  return { west, north, cover: cloudCover(mask, infrared) }
}

const blocks = new Map<string, ReturnType<typeof createDataset<CloudBlock>>>()

function blockAt(lat: number, lon: number) {
  const west = BLOCK.lonFrom + Math.floor((lon - BLOCK.lonFrom) / BLOCK.lonSize) * BLOCK.lonSize
  const south = BLOCK.latFrom + Math.floor((lat - BLOCK.latFrom) / BLOCK.latSize) * BLOCK.latSize
  const key = `${west}:${south}`
  const block = blocks.get(key) ?? createDataset<CloudBlock>({
    ttlMs: 8 * MINUTE_MS,
    keepOnErrorMs: 40 * MINUTE_MS,
    load: (_, signal) => loadBlock(west, south, signal).catch((error) => {
      console.error('EUMETSAT clouds:', error instanceof Error ? error.message : String(error))
      throw error
    }),
  })
  blocks.delete(key)
  blocks.set(key, block)
  if (blocks.size > MAX_BLOCKS) blocks.delete(blocks.keys().next().value as string)
  return block
}

/** How cloudy each of the points is, from 0 to 255, or null where the satellite does not see well. */
export async function cloudsOver(center: { lat: number; lon: number }, points: { lat: number; lon: number }[]) {
  if (Math.abs(center.lat) > REACH.lat || Math.abs(center.lon) > REACH.lon) return null
  const { west, north, cover } = await blockAt(center.lat, center.lon).current()
  const within = (value: number, size: number) => Math.min(Math.max(Math.floor(value / PIXEL_DEGREES), 0), size - 1)
  return Uint8Array.from(points, ({ lat, lon }) => cover[within(north - lat, SIZE.height) * SIZE.width + within(lon - west, SIZE.width)])
}
