/** The map under the radar and the stations, drawn here from small files of our own. See scripts/build-basemap.mjs. */
import reach from '../assets/basemap/box.json'
import nearUrl from '../assets/basemap/near.json?url'
import worldUrl from '../assets/basemap/world.json?url'

type Lines = number[][]
type Shapes = Record<'land' | 'water' | 'rivers' | 'roads' | 'regions' | 'borders', Lines>
type Town = [x: number, y: number, zoom: number, isCapital: number, name: string]
type Country = [x: number, y: number, zoom: number, name: string]

export type BasemapFile = Shapes & { countries: Country[]; towns: Town[] }
export type Path = { points: Float32Array; left: number; top: number; right: number; bottom: number }
export type Label = { x: number; y: number; zoom: number; text: string; kind: 'country' | 'city' | 'town' }
export type BasemapPart = { shapes: Record<keyof Shapes, Path[]>; labels: Label[] }
/** Detailed shapes of Central Europe, and coarse ones of all the rest. */
export type PartName = 'near' | 'world'

/** Pixels of the whole world in the units of the files. */
export const WORLD_UNITS = reach.world
/** The closest zoom drawn from the file. From the next one on, streets matter more than a clean look. */
export const BASEMAP_MAX_ZOOM = 10
const CITY_ZOOM = 6

function decode(steps: number[]): Path {
  const points = new Float32Array(steps.length)
  let [x, y] = [0, 0]
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < steps.length; i += 2) {
    points[i] = x += steps[i]
    points[i + 1] = y += steps[i + 1]
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  return { points, left, top, right, bottom }
}

/** The most important names first: they get their place on the map before the others. */
export function readBasemap({ countries, towns, ...shapes }: BasemapFile): BasemapPart {
  return {
    shapes: Object.fromEntries(Object.entries(shapes).map(([layer, lines]) => [layer, lines.map(decode)])) as BasemapPart['shapes'],
    labels: [
      ...countries.map(([x, y, zoom, text]) => ({ x, y, zoom, text, kind: 'country' as const })),
      ...towns.map(([x, y, zoom, isCapital, text]) => ({ x, y, zoom, text, kind: isCapital || zoom <= CITY_ZOOM ? ('city' as const) : ('town' as const) })),
    ],
  }
}

const URLS: Record<PartName, string> = { near: nearUrl, world: worldUrl }
const loading = new Map<PartName, Promise<BasemapPart>>()

async function fetchPart(name: PartName) {
  const response = await fetch(URLS[name])
  if (!response.ok) throw new Error(`Basemap answered ${response.status}`)
  return readBasemap(await response.json())
}

/** One for all maps. A failure is forgotten, so that the next map tries again. */
export function loadBasemap(name: PartName = 'near') {
  const known = loading.get(name)
  if (known) return known
  const part = fetchPart(name)
  loading.set(name, part)
  part.catch(() => loading.delete(name))
  return part
}

type Rect = { left: number; top: number; right: number; bottom: number }

export const touches = (path: Rect, area: Rect) =>
  path.left <= area.right && path.right >= area.left && path.top <= area.bottom && path.bottom >= area.top

/** Detailed shapes end at the edge of their box, so whatever reaches over it is drawn from the coarse ones. */
export function partFor({ left, top, right, bottom }: Rect): PartName {
  const [boxLeft, boxTop, boxRight, boxBottom] = reach.box
  return left >= boxLeft && top >= boxTop && right <= boxRight && bottom <= boxBottom ? 'near' : 'world'
}

/** Country names are for the far view; closer in they would stand in the middle of a field. */
const COUNTRY_MAX_ZOOM = 6

/** The names that fit without touching each other, in the order of their importance. */
export function placeLabels<Placed extends Rect>(labels: Label[], zoom: number, place: (label: Label) => Placed | null) {
  const placed: (Placed & { label: Label })[] = []
  for (const label of labels) {
    if (label.zoom > zoom || (label.kind === 'country' && zoom > COUNTRY_MAX_ZOOM)) continue
    const rect = place(label)
    if (rect && !placed.some((other) => touches(other, rect))) placed.push({ ...rect, label })
  }
  return placed
}
