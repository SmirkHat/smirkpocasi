import border from '../data/shmu-border.json'
import gauges from '../data/shmu-gauges.json'
import { createDataset, withoutLongWait } from '../src/server/dataset'
import { distanceToRingKm } from './orpAreas'

const MINUTE = 60_000
const RAIN_BASE = 'https://opendata.shmu.sk/meteorology/precipitation/now/data'
const ALERTS_URL = 'https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-slovakia'

// Simplified SHMÚ CAP district outlines along CZ (2026-12-28/0456 and 2026-12-29/0407),
// selected against ČÚZK ORP boundaries. Gauges are SHMÚ SietZrazkomernychStanic ZSA points.
export function nearbyDistricts(lat: number, lon: number) {
  if (lat < 48.4 || lat > 49.8 || lon < 16.6 || lon > 19.2) return []
  return Object.keys(border).filter(code => distanceToRingKm(border[code], [lon, lat]) <= 20)
}

type GaugeRow = { ind_zra: number; minuta: string; zra_uhrn: number | null }

export function gaugeTotals(rows: GaugeRow[]) {
  const values = new Map<number, Map<number, number>>()
  for (const { ind_zra, minuta, zra_uhrn } of rows) {
    // Despite the local file name the minute in the record is UTC.
    const ms = Date.parse(minuta + 'Z')
    if (!Number.isFinite(ms) || !Number.isFinite(zra_uhrn) || zra_uhrn < 0) continue
    if (!values.has(ind_zra)) values.set(ind_zra, new Map())
    values.get(ind_zra).set(ms, zra_uhrn)
  }
  return gauges.flatMap(gauge => {
    const readings = values.get(gauge.id)
    if (!readings) return []
    const end = Math.max(...readings.keys())
    let mm = 0
    for (let i = 0; i < 5; i++) {
      const value = readings.get(end - i * MINUTE)
      if (value === undefined) return []
      mm += value
    }
    return [{ ...gauge, time: new Date(end).toISOString(), mm: Math.round(mm * 100) / 100 }]
  })
}

const rain = createDataset<ReturnType<typeof gaugeTotals>>({
  ttlMs: 3 * MINUTE,
  keepOnErrorMs: 12 * MINUTE,
  async load(_, signal) {
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava' })
    for (const offset of [0, 86400000]) {
      const day = date.format(Date.now() - offset).replaceAll('-', '')
      const base = RAIN_BASE + '/' + day + '/'
      const index = await fetch(base, { signal })
      if (index.status === 404) continue
      if (!index.ok) throw new Error('SHMÚ gauge index unavailable')
      const files = [...(await index.text()).matchAll(/href="(aps1min%20-%20[\d-]+%20[\d-]+\.json)"/g)]
      const latest = files.at(-1)?.[1]
      if (!latest) continue
      const response = await fetch(base + latest, { signal })
      if (!response.ok) throw new Error('SHMÚ gauge snapshot unavailable')
      const snapshot = await response.json() as { data: GaugeRow[] }
      const totals = gaugeTotals(snapshot.data)
      if (!totals.length) throw new Error('No complete SHMÚ readings')
      return totals
    }
    throw new Error('No SHMÚ gauge snapshot')
  },
})

type Alert = { id: string; district: string; area: string; event: string; severity: string; onset: string; expires: string }

export function parseSlovakAlerts(xml: string) {
  if (!/<id>tag:meteoalarm\.org,[\d-]+:SK<\/id>/.test(xml) || !/<\/feed>\s*$/.test(xml)) throw new Error('Invalid Slovak feed')
  const alerts = new Map<string, Alert>()
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const read = (tag: string) => entry.match(new RegExp('<cap:' + tag + '>([^<]*)</cap:' + tag + '>'))?.[1].trim()
    const district = entry.match(/<valueName>EMMA_ID<\/valueName>\s*<value>(SK\d+)<\/value>/)?.[1]
    if (!district || !Object.hasOwn(border, district)) continue
    const id = read('identifier')
    if (!id || read('status') !== 'Actual' || read('scope') !== 'Public') continue
    const type = read('message_type')
    if (type !== 'Alert' && type !== 'Update') continue
    const severity = read('severity')
    const onset = read('onset') || read('effective')
    const expires = read('expires')
    const area = read('areaDesc')
    const event = read('event')
    if (!['Extreme', 'Severe', 'Moderate'].includes(severity) || !area || !event || !(Date.parse(expires) > Date.parse(onset))) continue
    alerts.set(id, { id, district, area, event, severity, onset, expires })
  }
  return [...alerts.values()]
}

const warnings = createDataset<Alert[]>({
  ttlMs: 5 * MINUTE,
  async load(_, signal) {
    const response = await fetch(ALERTS_URL, { signal })
    if (!response.ok) throw new Error('MeteoAlarm unavailable')
    return parseSlovakAlerts(await response.text())
  },
})

export function borderReport(lat: number, lon: number, districts: string[], totals: ReturnType<typeof gaugeTotals> | null, alerts: Alert[] | null, now: number) {
  const nearest = totals?.flatMap(({ name, time, mm, lat: y, lon: x }) => {
    const age = now - Date.parse(time)
    const km = Math.hypot((lat - y) * 111.32, (lon - x) * 111.32 * Math.cos(lat * Math.PI / 180))
    return age >= 0 && age <= 20 * MINUTE && km <= 30 ? [{ name, time, mm, km }] : []
  }).sort((a, b) => a.km - b.km)[0]
  return {
    rain: nearest ? { ...nearest, km: Math.round(nearest.km) } : null,
    warnings: alerts?.filter(a => districts.includes(a.district) && Date.parse(a.expires) > now && Date.parse(a.onset) <= now + 48 * 60 * MINUTE) ?? null,
  }
}

export function slovakBorderAtHand(lat: number, lon: number) {
  const districts = nearbyDistricts(lat, lon)
  if (!districts.length) return null
  const totals = rain.atHand()
  const alerts = warnings.atHand()
  // During the first paint an unfinished download isn't evidence of an outage.
  return alerts ? borderReport(lat, lon, districts, totals, alerts, Date.now()) : null
}

export async function slovakBorderAt(lat: number, lon: number) {
  const districts = nearbyDistricts(lat, lon)
  if (!districts.length) return null
  const [totals, alerts] = await Promise.all([withoutLongWait(rain.current()), withoutLongWait(warnings.current())])
  return borderReport(lat, lon, districts, totals, alerts, Date.now())
}
