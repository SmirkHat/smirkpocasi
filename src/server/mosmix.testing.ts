import { deflateRawSync } from 'node:zlib'

const HOUR_MS = 3_600_000

/** A zip as DWD sends it, with one deflated file. */
export function kmz(text: string) {
  const name = Buffer.from('a.kml')
  const data = deflateRawSync(Buffer.from(text, 'latin1'))
  const entry = Buffer.alloc(30)
  entry.writeUInt32LE(0x04034b50, 0)
  entry.writeUInt16LE(name.length, 26)
  const directory = Buffer.alloc(46)
  directory.writeUInt32LE(0x02014b50, 0)
  directory.writeUInt16LE(8, 10)
  directory.writeUInt32LE(data.length, 20)
  directory.writeUInt16LE(name.length, 28)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt32LE(entry.length + name.length + data.length, 16)
  return Buffer.concat([entry, name, data, directory, name, end])
}

export function kmlElement(name: string, values: (string | number)[]) {
  return `<dwd:Forecast dwd:elementName="${name}">\n<dwd:value>      ${values.join('     ')} </dwd:value></dwd:Forecast>`
}

/** Ordinary weather at a station: 5 °C at 80 % humidity, overcast, dry, a light wind from the west. */
const QUIET = { TTT: 278.15, Td: 275, FF: 2, FX1: 5, DD: 270, PPPP: 101_500, Neff: 95, VV: 20_000, RR1c: 0, R101: 3, ww: 3 }

type Elements = Partial<Record<keyof typeof QUIET, (time: number) => number | string>>

/** The file of a run: hourly values for ten days from the hour after its issue, as in the real ones. */
export function mosmixFile(issuedAt: number, elements: Elements = {}) {
  const times = Array.from({ length: 247 }, (_, index) => issuedAt + (index + 1) * HOUR_MS)
  const steps = times.map((time) => `<dwd:TimeStep>${new Date(time).toISOString()}</dwd:TimeStep>`)
  const columns = Object.entries(QUIET).map(([name, value]) => kmlElement(name, times.map((time) => elements[name as keyof typeof QUIET]?.(time) ?? value)))
  return kmz(`<dwd:IssueTime>${new Date(issuedAt).toISOString()}</dwd:IssueTime>${steps.join('')}${columns.join('')}`)
}

const RUN_MS = 6 * HOUR_MS
const PUBLISHED_AFTER_MS = 78 * 60_000

/** When the file at the address was issued. Runs start at 3, 9, 15 and 21 UTC and come out 78 minutes later. */
export function runOf(url: string, now: number) {
  const named = url.match(/MOSMIX_L_(\d{4})(\d\d)(\d\d)(\d\d)_/)
  if (named) return Date.parse(`${named[1]}-${named[2]}-${named[3]}T${named[4]}:00:00Z`)
  return Math.floor((now - PUBLISHED_AFTER_MS - 3 * HOUR_MS) / RUN_MS) * RUN_MS + 3 * HOUR_MS
}
