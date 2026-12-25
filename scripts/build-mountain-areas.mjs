#!/usr/bin/env node
/**
 * Writes data/mountain-areas.json: outlines of the mountain ranges ČHMÚ writes a forecast of their own for.
 * Run it by hand if ČHMÚ changes the ranges. The app only reads the result.
 */
import { writeFile } from 'node:fs/promises'

const BASE = 'https://opendata.chmi.cz/meteorology/weather/forecast/now/'
const KM_PER_LAT = 111.32
/** Middle of Czechia, close enough to simplify an outline. */
const KM_PER_LON = 71.6
const TOLERANCE_KM = 1

async function get(path = '') {
  const response = await fetch(BASE + path)
  if (!response.ok) throw new Error(`${path} answered ${response.status}`)
  return response
}

function distanceKm([px, py], [ax, ay], [bx, by]) {
  const [dx, dy] = [(bx - ax) * KM_PER_LON, (by - ay) * KM_PER_LAT]
  const [x, y] = [(px - ax) * KM_PER_LON, (py - ay) * KM_PER_LAT]
  const length = dx * dx + dy * dy
  const along = length ? Math.min(1, Math.max(0, (x * dx + y * dy) / length)) : 0
  return Math.hypot(x - along * dx, y - along * dy)
}

/** Douglas-Peucker. */
function simplify(line) {
  const [first, last] = [line[0], line.at(-1)]
  const distances = line.map((point) => distanceKm(point, first, last))
  const farthest = distances.indexOf(Math.max(...distances))
  if (distances[farthest] <= TOLERANCE_KM) return [first, last]
  return [...simplify(line.slice(0, farthest + 1)).slice(0, -1), ...simplify(line.slice(farthest))]
}

/** A closed ring starts and ends at one point, so it is simplified in two halves. */
function simplifyRing(ring) {
  const half = Math.floor(ring.length / 2)
  const points = [...simplify(ring.slice(0, half + 1)).slice(0, -1), ...simplify(ring.slice(half))]
  return points.map((point) => point.map((value) => Math.round(value * 1000) / 1000))
}

const names = [...(await (await get()).text()).matchAll(/href="(web_pCH1tx_(RP[A-Z]{2})_\d{6}(?:_CCA)?\.json)"/g)]
const newest = new Map(names.map(([, name, office]) => [office, name]))

const areas = []
for (const [office, name] of newest) {
  const { geometry } = (await (await get(name)).json()).data.features[0]
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  areas.push({ office, rings: polygons.flat().map(simplifyRing) })
}
if (areas.length !== 10) throw new Error(`Expected ten ranges, found ${areas.length}`)

await writeFile(new URL('../data/mountain-areas.json', import.meta.url), `[\n${areas.map((area) => JSON.stringify(area)).join(',\n')}\n]\n`)
console.log(areas.map(({ office, rings }) => `${office}: ${rings.length} rings, ${rings.flat().length} points`).join('\n'))
