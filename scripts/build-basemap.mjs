#!/usr/bin/env node
/**
 * Writes src/assets/basemap: coasts, borders, rivers, motorways and towns for the maps, so that they need no tile
 * server and no key. Central Europe is a file of its own, so that few visitors ever need the other one. Run it by hand when the sources change; the app only reads the result.
 *
 *   node scripts/build-basemap.mjs [folder with the downloaded sources]
 *
 * Shapes: Natural Earth, public domain. Towns: GeoNames (cities1000.txt from cities1000.zip), CC BY 4.0. Czech names of
 * towns: Wikidata, CC0.
 */
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'

const NATURAL_EARTH = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
const WIKIDATA = 'https://query.wikidata.org/sparql'
const USER_AGENT = 'basemap-build/1.0'
const folder = process.argv[2] ?? '.'

/** Pixels of the world at zoom 10, the closest one drawn from this file. */
const WORLD = 2 ** 18
/** Drawn in detail: as far as the Adriatic and the Baltic. */
const DETAIL = { west: 5, south: 42, east: 25, north: 56 }
const DETAIL_TOLERANCE = 1.5
const WORLD_TOLERANCE = 28
/** About 9 km in the middle of Europe. */
const SUBURB_PIXELS = 90
const NAMES_PER_QUERY = 800

async function shapes(name) {
  const path = join(folder, `${name}.geojson`)
  const text = existsSync(path) ? await readFile(path, 'utf8') : await (await fetch(`${NATURAL_EARTH}${name}.geojson`)).text()
  return JSON.parse(text).features.filter((feature) => feature.geometry)
}

function project([lon, lat]) {
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180)
  return [((lon + 180) / 360) * WORLD, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * WORLD]
}

const [left, top] = project([DETAIL.west, DETAIL.north])
const [right, bottom] = project([DETAIL.east, DETAIL.south])
const box = [left, top, right, bottom].map(Math.round)
const isInBox = ([x, y]) => x >= left && x <= right && y >= top && y <= bottom

/** Douglas-Peucker without recursion: a coast has more points than the stack has room for. */
function simplify(line, tolerance) {
  const keep = new Uint8Array(line.length)
  keep[0] = keep[line.length - 1] = 1
  const parts = [[0, line.length - 1]]
  while (parts.length) {
    const [from, to] = parts.pop()
    const [ax, ay] = line[from]
    const [dx, dy] = [line[to][0] - ax, line[to][1] - ay]
    const length = dx * dx + dy * dy
    let [farthest, distance] = [0, tolerance]
    for (let i = from + 1; i < to; i++) {
      const [x, y] = [line[i][0] - ax, line[i][1] - ay]
      const along = length ? Math.min(1, Math.max(0, (x * dx + y * dy) / length)) : 0
      const away = Math.hypot(x - along * dx, y - along * dy)
      if (away > distance) [farthest, distance] = [i, away]
    }
    if (farthest) {
      keep[farthest] = 1
      parts.push([from, farthest], [farthest, to])
    }
  }
  return line.filter((_, index) => keep[index])
}

/** Sutherland-Hodgman. What it adds runs along the edge of the box, where no tile is drawn from the detailed shapes. */
function clipRing(ring) {
  const edges = [[0, left, 1], [0, right, -1], [1, top, 1], [1, bottom, -1]]
  return edges.reduce((points, [axis, limit, side]) => {
    const inside = (point) => (point[axis] - limit) * side >= 0
    return points.flatMap((point, index) => {
      const before = points.at(index - 1)
      const share = (limit - before[axis]) / (point[axis] - before[axis])
      const crossing = [0, 1].map((i) => before[i] + share * (point[i] - before[i]))
      if (inside(point)) return inside(before) ? [point] : [crossing, point]
      return inside(before) ? [crossing] : []
    })
  }, ring)
}

/** The pieces of a line that are in the box, each with one point beyond its edge. */
function clipLine(line) {
  const pieces = [[]]
  line.forEach((point, index) => {
    const near = [line[index - 1], point, line[index + 1]].some((other) => other && isInBox(other))
    if (near) pieces.at(-1).push(point)
    else if (pieces.at(-1).length) pieces.push([])
  })
  return pieces.filter((piece) => piece.length > 1)
}

/** Whole numbers, each as the step from the one before. */
function encode(line) {
  let [x, y] = [0, 0]
  return line.flatMap((point) => {
    const [nextX, nextY] = point.map(Math.round)
    const step = [nextX - x, nextY - y]
    ;[x, y] = [nextX, nextY]
    return step
  })
}

const linesOf = ({ type, coordinates }) => (type === 'LineString' ? [coordinates] : coordinates)
const ringsOf = ({ type, coordinates }) => (type === 'Polygon' ? coordinates : coordinates.flat())

function size(line) {
  const [xs, ys] = [line.map(([x]) => x), line.map(([, y]) => y)]
  const span = (values) => values.reduce((a, b) => Math.max(a, b)) - values.reduce((a, b) => Math.min(a, b))
  return Math.max(span(xs), span(ys))
}

function lines(features, { detailed, smallest = 0 }) {
  return features
    .flatMap(({ geometry }) => linesOf(geometry))
    .map((line) => line.map(project))
    .flatMap((line) => (detailed ? clipLine(line) : [line]))
    .filter((line) => size(line) > smallest)
    .map((line) => encode(simplify(line, detailed ? DETAIL_TOLERANCE : WORLD_TOLERANCE)))
}

function areas(features, { detailed, smallest }) {
  return features
    .flatMap(({ geometry }) => ringsOf(geometry))
    .map((ring) => ring.map(project))
    .map((ring) => (detailed ? clipRing(ring) : ring))
    .filter((ring) => ring.length > 3 && size(ring) > smallest)
    .map((ring) => simplify(ring, detailed ? DETAIL_TOLERANCE : WORLD_TOLERANCE))
    .filter((ring) => ring.length > 3)
    .map(encode)
}

/** The zoom a town appears at. Those near home come sooner. */
function firstZoom({ population, country, isCapital, point }) {
  if (isCapital && population > 300_000) return 4
  if (country === 'CZ' || country === 'SK') return [[300_000, 5], [90_000, 6], [35_000, 7], [9_000, 8], [3_000, 9], [0, 10]].find(([least]) => population >= least)[1]
  const isNear = isInBox(point)
  const steps = [[3_000_000, 4], [1_000_000, 5], [400_000, 6], ...(isNear ? [[150_000, 7], [50_000, 8], [20_000, 9], [12_000, 10]] : [[250_000, 7]])]
  return steps.find(([least]) => population >= least)?.[1] ?? null
}

async function askWikidata(query) {
  const response = await fetch(WIKIDATA, {
    method: 'POST',
    headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
    body: new URLSearchParams({ query }),
  })
  if (response.ok) return (await response.json()).results.bindings
  if (response.status !== 429) throw new Error(`Wikidata answered ${response.status}`)
  await setTimeout((Number(response.headers.get('retry-after')) || 60) * 1000)
  return askWikidata(query)
}

/** Kept next to the sources, so that a run that was cut short goes on where it stopped. */
async function czechNames(ids) {
  const path = join(folder, 'czech-names.json')
  const names = existsSync(path) ? JSON.parse(await readFile(path, 'utf8')) : {}
  const missing = ids.filter((id) => !(id in names))
  for (let from = 0; from < missing.length; from += NAMES_PER_QUERY) {
    const part = missing.slice(from, from + NAMES_PER_QUERY)
    const values = part.map((id) => `"${id}"`).join(' ')
    for (const id of part) names[id] = null
    for (const { id, name } of await askWikidata(`SELECT ?id ?name { VALUES ?id { ${values} } ?town wdt:P1566 ?id; rdfs:label ?name. FILTER(LANG(?name) = "cs") }`)) names[id.value] = name.value
    await writeFile(path, JSON.stringify(names))
  }
  return names
}

async function towns() {
  const text = await readFile(join(folder, 'cities1000.txt'), 'utf8')
  const all = text.trim().split('\n').flatMap((row) => {
    const field = row.split('\t')
    // Parts of towns, and places nobody lives in any more.
    if (['PPLX', 'PPLH', 'PPLQ', 'PPLW', 'PPLCH'].includes(field[7])) return []
    // So is everything in the region of Prague but Prague itself.
    if (field[8] === 'CZ' && field[10] === '52' && field[7] !== 'PPLC') return []
    const town = { id: field[0], name: field[1], point: project([Number(field[5]), Number(field[4])]), country: field[8], population: Number(field[14]), isCapital: field[7] === 'PPLC' }
    const zoom = firstZoom(town)
    return zoom === null ? [] : [{ ...town, zoom }]
  })
  const names = await czechNames(all.map(({ id }) => id))
  const isHome = ({ country }) => country === 'CZ' || country === 'SK'
  /** Districts of a big city are listed as towns of their own. */
  const isSuburb = (town) => !isHome(town) && all.some((other) =>
    other.population > 8 * town.population && Math.hypot(other.point[0] - town.point[0], other.point[1] - town.point[1]) < SUBURB_PIXELS)
  return all
    .filter((town) => !isSuburb(town))
    .sort((a, b) => a.zoom - b.zoom || Number(b.isCapital) - Number(a.isCapital) || b.population - a.population)
    .map(({ id, name, point, zoom, isCapital }) => [...point.map(Math.round), zoom, isCapital ? 1 : 0, (names[id] ?? name).replace(/ \(.*\)$/, '')])
}

const countryName = new Intl.DisplayNames(['cs'], { type: 'region' })
const allCountries = (await shapes('ne_50m_admin_0_countries')).flatMap(({ properties: p }) => {
  const code = [p.ISO_A2, p.ISO_A2_EH].find((value) => /^[A-Z]{2}$/.test(value))
  return code && p.LABELRANK <= 5 ? [[...project([p.LABEL_X, p.LABEL_Y]).map(Math.round), Math.max(3, Math.floor(p.MIN_LABEL)), countryName.of(code)]] : []
})
const allTowns = await towns()

const isMotorway = ({ properties }) => properties.type === 'Major Highway'
const neighbours = new Set(['Czech Republic', 'Czechia', 'Slovakia', 'Germany', 'Austria', 'Poland'])
const isRegionNearby = ({ properties }) => neighbours.has(properties.ADM0_NAME ?? properties.adm0_name)
const near = { detailed: true, smallest: 3 }
const far = { detailed: false, smallest: 200 }

const files = {
  near: {
    land: areas(await shapes('ne_10m_land'), near),
    water: areas([...(await shapes('ne_10m_lakes')), ...(await shapes('ne_10m_lakes_europe'))], near),
    rivers: lines([...(await shapes('ne_10m_rivers_lake_centerlines')), ...(await shapes('ne_10m_rivers_europe'))], { ...near, smallest: 12 }),
    roads: lines((await shapes('ne_10m_roads')).filter(isMotorway), near),
    regions: lines((await shapes('ne_10m_admin_1_states_provinces_lines')).filter(isRegionNearby), near),
    borders: lines(await shapes('ne_10m_admin_0_boundary_lines_land'), near),
    countries: allCountries.filter(isInBox),
    towns: allTowns.filter(isInBox),
  },
  world: {
    land: areas(await shapes('ne_50m_land'), { ...far, smallest: 90 }),
    water: areas(await shapes('ne_50m_lakes'), far),
    rivers: lines(await shapes('ne_50m_rivers_lake_centerlines'), far),
    roads: [],
    regions: [],
    borders: lines(await shapes('ne_50m_admin_0_boundary_lines_land'), { ...far, smallest: 0 }),
    countries: allCountries.filter((country) => !isInBox(country)),
    towns: allTowns.filter((town) => !isInBox(town)),
  },
  box: { world: WORLD, box },
}

for (const [name, content] of Object.entries(files)) {
  const text = `${JSON.stringify(content)}\n`
  await writeFile(new URL(`../src/assets/basemap/${name}.json`, import.meta.url), text)
  console.log(name, `${Math.round(text.length / 1024)} KB, ${Math.round(gzipSync(text).length / 1024)} KB zipped`)
  for (const [part, { length }] of Object.entries(content)) if (length > 4) console.log('  ', part, length)
}
