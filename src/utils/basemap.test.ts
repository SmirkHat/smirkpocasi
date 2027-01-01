import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import reach from '../assets/basemap/box.json'
import { partFor, placeLabels, readBasemap, type BasemapFile, type Label } from './basemap'

const near = JSON.parse(readFileSync(new URL('../assets/basemap/near.json', import.meta.url), 'utf8')) as BasemapFile

it('adds up the steps of a line and knows how far it reaches', () => {
  const { shapes } = readBasemap({ land: [[10, 20, 5, -5, -8, 1]], water: [], rivers: [], roads: [], regions: [], borders: [], countries: [], towns: [] })
  expect([...shapes.land[0].points]).toEqual([10, 20, 15, 15, 7, 16])
  expect(shapes.land[0]).toMatchObject({ left: 7, right: 15, top: 15, bottom: 20 })
})

it('draws a tile in detail only when all of it lies where the details reach', () => {
  const [left, top, right, bottom] = reach.box
  expect(partFor({ left: left + 1, top: top + 1, right: right - 1, bottom: bottom - 1 })).toBe('near')
  expect(partFor({ left: left - 1, top: top + 1, right: right - 1, bottom: bottom - 1 })).toBe('world')
})

it('gives its place to the more important name and waits with small towns for a closer view', () => {
  const label = (text: string, x: number, zoom: number, kind: Label['kind'] = 'town'): Label => ({ text, x, y: 0, zoom, kind })
  const labels = [label('Česko', 500, 3, 'country'), label('Praha', 0, 4, 'city'), label('Kladno', 30, 7), label('Beroun', 90, 8)]
  const shown = (zoom: number) => placeLabels(labels, zoom, ({ x }) => ({ left: x - 20, right: x + 20, top: 0, bottom: 10 })).map(({ label: { text } }) => text)
  expect(shown(6)).toEqual(['Česko', 'Praha'])
  // Kladno would touch Praha.
  expect(shown(8)).toEqual(['Praha', 'Beroun'])
})

it('names foreign towns in Czech and has the small ones at home', () => {
  const names = new Set(near.towns.map(([, , , , name]) => name))
  for (const name of ['Praha', 'Vídeň', 'Drážďany', 'Vratislav', 'Benešov']) expect(names).toContain(name)
  expect(near.countries.map(([, , , name]) => name)).toContain('Česko')
})
