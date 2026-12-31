import { parsePragueTime } from '../utils/weatherMath'
import { createDataset } from './dataset'

const STATIONS = new Map([
  ['Pula', 'pula'],
  ['Rovinj-Sv.Ivan n/p', 'rovinj'],
  ['Zadar', 'zadar'],
  ['Split', 'split'],
  ['Dubrovnik', 'dubrovnik'],
])

type Observation = { station: string; temperature: number; measuredAt: string }

function terms(row: string) {
  // Empty slots must keep their column, especially for manual stations.
  return Array.from(row.matchAll(/<Termin\s*(?:\/>|>([^<]*)<\/Termin>)/g), match => match[1]?.trim() || '')
}

export function parseSeaObservations(xml: string, now: number) {
  const date = xml.match(/<Datum>(\d{1,2})\.(\d{1,2})\.(\d{4})\.?<\/Datum>/)
  const [header, ...rows] = Array.from(xml.matchAll(/<Podatci>([\s\S]*?)<\/Podatci>/g), match => match[1])
  if (!date || !header || !xml.includes('</Temperature_mora>')) throw new Error('Invalid DHMZ sea data')
  const day = `${date[3]}-${date[2].padStart(2, '0')}-${date[1].padStart(2, '0')}`
  if (new Date(day).toISOString().slice(0, 10) !== day) throw new Error('Invalid DHMZ date')
  const hours = terms(header)
  if (!hours.length || hours.some(hour => !/^(?:[01]\d|2[0-3])$/.test(hour))) throw new Error('Invalid DHMZ hours')
  // Croatia and Czechia use the same local time, including daylight saving.
  const times = hours.map(hour => parsePragueTime(`${day}T${hour}:00`).getTime())
  const readings = new Map<string, Observation>()
  for (const row of rows) {
    const station = row.match(/<Postaja\b[^>]*>([^<]+)<\/Postaja>/)?.[1].trim()
    const id = STATIONS.get(station)
    if (!id) continue
    const values = terms(row)
    if (values.length !== times.length) continue
    let latest = -Infinity
    for (const [index, time] of times.entries()) {
      if (time > now || time <= latest || !values[index]) continue
      const temperature = Number(values[index])
      if (!Number.isFinite(temperature) || temperature < -2 || temperature > 40) continue
      latest = time
      readings.set(id, { station, temperature, measuredAt: new Date(time).toISOString() })
    }
  }
  if (!readings.size) throw new Error('Missing DHMZ sea measurements')
  return readings
}

export const marineObservations = createDataset<Map<string, Observation>>({
  ttlMs: 15 * 60_000,
  keepOnErrorMs: 3 * 3_600_000,
  load: async (_, signal) => {
    const response = await fetch('https://vrijeme.hr/more_n.xml', { signal })
    if (!response.ok) throw new Error(`DHMZ sea data: HTTP ${response.status}`)
    return parseSeaObservations(await response.text(), Date.now())
  },
})

export function recentObservation(readings: Map<string, Observation> | null, id: string, now: number) {
  const reading = readings?.get(id)
  if (!reading) return null
  const age = now - Date.parse(reading.measuredAt)
  return age >= 0 && age < 24 * 3_600_000 ? reading : null
}
