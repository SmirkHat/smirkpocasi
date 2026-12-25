#!/usr/bin/env node
/**
 * Writes data/climate-normals.json: the normal daily maximum of every month at ČHMÚ's stations.
 * Run it by hand when ČHMÚ publishes new normals (the next period is 2001-2030). The app only reads the result.
 */
import { writeFile } from 'node:fs/promises'

const BASE = 'https://opendata.chmi.cz/meteorology/products/climate_normal_stations/period_1991_2020/'
const DAILY_MAXIMUM = 'TMA'
const MONTHS = 12

async function rows(path) {
  const response = await fetch(BASE + path)
  if (!response.ok) throw new Error(`${path} answered ${response.status}`)
  const text = (await response.text()).replace(/^\uFEFF/, '')
  // Some files are separated by commas, others by semicolons with a decimal comma.
  const separator = text.includes(';') ? ';' : ','
  return text.trim().split(/\r?\n/).slice(1).map((line) => line.split(separator))
}

const number = (text) => Number(text.replace(',', '.'))

/** The thirteenth row is the whole year. */
async function monthlyMaxima(station) {
  const values = (await rows(`temperature/${station}_${DAILY_MAXIMUM}_1991_2020_normal.csv`)).map((row) => number(row[3])).slice(0, MONTHS)
  if (values.length !== MONTHS || !values.every(Number.isFinite)) throw new Error(`${station} is incomplete`)
  return values
}

const stations = []
for (const [id, , , , name, lon, lat, elevation] of await rows('temperature_1991_2020_list_of_stations.csv')) {
  try {
    const maxima = await monthlyMaxima(id)
    stations.push({ name, lat: number(lat), lon: number(lon), elevation: Math.round(number(elevation)), maxima })
  } catch (error) {
    console.warn(`${name} left out: ${error.message}`)
  }
}

await writeFile(new URL('../data/climate-normals.json', import.meta.url), `[\n${stations.map((station) => JSON.stringify(station)).join(',\n')}\n]\n`)
console.log(`${stations.length} stations`)
