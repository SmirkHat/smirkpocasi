import { MAP, UNKNOWN, dbzOf, type Point } from './radarMap'

/**
 * The echo within this distance decides how it moves over the place. With none, the place counts as without echo: at
 * gauges only 2 % of the rain up to two hours ahead came with no echo within 100 km.
 */
const WINDOW_HALF_KM = 80
/** Farthest shift that is tried: 128 km/h over half an hour. */
const REACH_KM = 64
/** Fewer cells with echo than this give a random match. */
const MIN_ECHO_SHARE = 0.01
const COARSE_KM = 4
const FINE_KM = 2

type Grid = { cells: Float32Array; width: number; height: number; cellKm: number }
type Window = { fromCol: number; toCol: number; fromRow: number; toRow: number }

/** Mean echo strength in cells of `cellKm`; unknown pixels count as dry. */
function shrink(map: Uint8Array, cellKm: number): Grid {
  const width = Math.floor(MAP.width / cellKm)
  const height = Math.floor(MAP.height / cellKm)
  const cells = new Float32Array(width * height)
  for (let row = 0; row < height * cellKm; row += 1) {
    for (let col = 0; col < width * cellKm; col += 1) {
      const level = map[row * MAP.width + col]
      if (level !== UNKNOWN) cells[Math.floor(row / cellKm) * width + Math.floor(col / cellKm)] += dbzOf(level)
    }
  }
  return { cells, width, height, cellKm }
}

const grids = new WeakMap<Uint8Array, Map<number, Grid>>()

/** Every place on the map uses the same grids. */
function gridOf(map: Uint8Array, cellKm: number) {
  const known = grids.get(map) ?? new Map<number, Grid>()
  grids.set(map, known)
  const grid = known.get(cellKm) ?? shrink(map, cellKm)
  known.set(cellKm, grid)
  return grid
}

function windowAround({ col, row }: Point, { width, height, cellKm }: Grid): Window {
  const half = WINDOW_HALF_KM / cellKm
  const centre = { col: Math.floor(col / cellKm), row: Math.floor(row / cellKm) }
  return {
    fromCol: Math.max(0, centre.col - half),
    toCol: Math.min(width, centre.col + half),
    fromRow: Math.max(0, centre.row - half),
    toRow: Math.min(height, centre.row + half),
  }
}

function echoShare({ cells, width }: Grid, { fromCol, toCol, fromRow, toRow }: Window) {
  let wet = 0
  for (let row = fromRow; row < toRow; row += 1) {
    for (let col = fromCol; col < toCol; col += 1) if (cells[row * width + col] > 0) wet += 1
  }
  return wet / ((toRow - fromRow) * (toCol - fromCol))
}

/** Normalised correlation of the window in `before` with the same window moved by `shift` cells in `after`. */
function similarity(before: Grid, after: Grid, window: Window, shift: Point) {
  let product = 0
  let energyBefore = 0
  let energyAfter = 0
  const fromRow = Math.max(window.fromRow, -shift.row)
  const toRow = Math.min(window.toRow, after.height - shift.row)
  const fromCol = Math.max(window.fromCol, -shift.col)
  const toCol = Math.min(window.toCol, after.width - shift.col)
  for (let row = fromRow; row < toRow; row += 1) {
    for (let col = fromCol; col < toCol; col += 1) {
      const from = before.cells[row * before.width + col]
      const to = after.cells[(row + shift.row) * after.width + col + shift.col]
      product += from * to
      energyBefore += from * from
      energyAfter += to * to
    }
  }
  return energyBefore && energyAfter ? product / Math.sqrt(energyBefore * energyAfter) : 0
}

function bestShift(before: Grid, after: Grid, window: Window, around: Point, reach: number): Point {
  let best = around
  let bestScore = 0
  for (let row = around.row - reach; row <= around.row + reach; row += 1) {
    for (let col = around.col - reach; col <= around.col + reach; col += 1) {
      const score = similarity(before, after, window, { col, row })
      if (score > bestScore) {
        best = { col, row }
        bestScore = score
      }
    }
  }
  return best
}

const STILL: Point = { col: 0, row: 0 }

/** Kilometres per minute in which the echo around the place moves between two maps. */
export function echoMotion(before: Uint8Array, after: Uint8Array, minutes: number, point: Point): Point {
  const coarse = gridOf(before, COARSE_KM)
  const fine = gridOf(before, FINE_KM)
  const window = windowAround(point, coarse)
  if (echoShare(coarse, window) < MIN_ECHO_SHARE) return STILL
  const rough = bestShift(coarse, gridOf(after, COARSE_KM), window, STILL, REACH_KM / COARSE_KM)
  const start = { col: (rough.col * COARSE_KM) / FINE_KM, row: (rough.row * COARSE_KM) / FINE_KM }
  const shift = bestShift(fine, gridOf(after, FINE_KM), windowAround(point, fine), start, COARSE_KM / FINE_KM)
  return { col: (shift.col * FINE_KM) / minutes, row: (shift.row * FINE_KM) / minutes }
}
