import { gunzipSync } from 'node:zlib'
import { createDataset } from './dataset'
import { withTimeout } from './fetchProvidersServer'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const IMS_BASE = 'https://noaadata.apps.nsidc.org/NOAA/G02156/24km'
const GRID_SIZE = 1024
const CELL_KM = 23.8125
const EARTH_RADIUS_KM = 6371.2
const CENTRAL_LON = -80

export type ImsSnowReport = {
  date: string
  covered: boolean
  resolutionKm: 24
}

type ImsGrid = { date: string; rows: string[] }

function inCzechia(lat: number, lon: number) {
  return lat >= 48.55 && lat <= 51.06 && lon >= 12.09 && lon <= 18.87
}

function dayOfYearUtc(epochMs: number): { year: number; doy: string; iso: string } {
  const date = new Date(epochMs)
  const year = date.getUTCFullYear()
  const start = Date.UTC(year, 0, 1)
  const day = Math.floor((epochMs - start) / DAY_MS) + 1
  return { year, doy: String(day).padStart(3, '0'), iso: date.toISOString().slice(0, 10) }
}

export function parseImsGrid(text: string, date: string): ImsGrid | null {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => line.length === GRID_SIZE && /^[0-4]+$/.test(line))
  if (start < 0) return null
  const rows = lines.slice(start).filter((line) => line.length === GRID_SIZE)
  return rows.length === GRID_SIZE ? { date, rows } : null
}

/** Polar stereographic projection (true lat 60° N, central lon 80° W) matching NOAA/NSIDC G02156 24 km ASCII files. */
export function imsCell(lat: number, lon: number): { row: number; col: number } {
  const rad = Math.PI / 180
  const k0 = (1 + Math.sin(60 * rad)) / 2
  const rho = 2 * EARTH_RADIUS_KM * k0 * Math.tan(((90 - lat) * rad) / 2)
  const theta = (lon - CENTRAL_LON) * rad
  const xKm = rho * Math.sin(theta)
  const yKm = -rho * Math.cos(theta)
  return {
    row: Math.floor(GRID_SIZE / 2 + yKm / CELL_KM),
    col: Math.floor(GRID_SIZE / 2 + xKm / CELL_KM),
  }
}

export function readImsSnow(grid: ImsGrid, lat: number, lon: number): ImsSnowReport | null {
  const { row, col } = imsCell(lat, lon)
  const value = grid.rows[row]?.[col]
  // 1 = sea, 2 = bare land, 3 = sea ice, 4 = snow-covered land
  if (value !== '2' && value !== '4') return null
  return { date: grid.date, covered: value === '4', resolutionKm: 24 }
}

const imsGrid = createDataset<ImsGrid | null>({
  ttlMs: 6 * HOUR_MS,
  keepOnErrorMs: DAY_MS,
  load: async (previous, signal) => {
    const now = Date.now()
    for (const backDays of [0, 1, 2]) {
      const stamp = dayOfYearUtc(now - backDays * DAY_MS)
      if (previous?.date === stamp.iso) return previous
      const url = `${IMS_BASE}/${stamp.year}/ims${stamp.year}${stamp.doy}_00UTC_24km_v1.3.asc.gz`
      const response = await fetch(url, { signal })
      if (!response.ok) continue
      const text = gunzipSync(Buffer.from(await response.arrayBuffer())).toString('utf8')
      const grid = parseImsGrid(text, stamp.iso)
      if (grid) return grid
    }
    return previous ?? null
  },
})

/** Satellite snow cover outside Czechia (where ČHMÚ station snow depth in cm is available). */
export async function imsSnowAt(lat: number, lon: number): Promise<ImsSnowReport | null> {
  if (lat < 20 || inCzechia(lat, lon)) return null
  try {
    const grid = await withTimeout(imsGrid.current(), 4500, 'IMS snow')
    return grid ? readImsSnow(grid, lat, lon) : null
  } catch {
    return null
  }
}
