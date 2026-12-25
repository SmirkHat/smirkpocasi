export type BenchmarkField = 'temperature' | 'wind' | 'rain'
export type BenchmarkDataset = 'live' | 'archive'

export const BENCHMARK_FIELDS: BenchmarkField[] = ['temperature', 'wind', 'rain']

/** `elevation` in metres, from the station lists of ČHMÚ and SHMÚ. */
export const STATIONS = [
  { id: '11518', name: 'Praha Ruzyně', lat: 50.100278, lon: 14.255556, elevation: 364 },
  { id: '11723', name: 'Brno Tuřany', lat: 49.153056, lon: 16.688889, elevation: 241 },
  { id: '11450', name: 'Plzeň', lat: 49.764722, lon: 13.378889, elevation: 360 },
  { id: '11546', name: 'České Budějovice', lat: 48.951944, lon: 14.469722, elevation: 395 },
  { id: '11603', name: 'Liberec', lat: 50.76972, lon: 15.02389, elevation: 398 },
  { id: '11652', name: 'Pardubice', lat: 50.016111, lon: 15.740273, elevation: 224 },
  { id: '11774', name: 'Holešov', lat: 49.320556, lon: 17.57, elevation: 222 },
  { id: '11406', name: 'Cheb', lat: 50.068333, lon: 12.391389, elevation: 483 },
  { id: '11698', name: 'Kuchařovice', lat: 48.881111, lon: 16.085278, elevation: 334 },
  { id: '11710', name: 'Luká', lat: 49.652222, lon: 16.953333, elevation: 510 },
  { id: '11683', name: 'Svratouch', lat: 49.735, lon: 16.034167, elevation: 734 },
  { id: '11509', name: 'Doksany', lat: 50.45889, lon: 14.17, elevation: 158 },
  { id: '11414', name: 'Karlovy Vary', lat: 50.201667, lon: 12.914167, elevation: 603 },
  { id: '11502', name: 'Ústí nad Labem', lat: 50.68333, lon: 14.04111, elevation: 375 },
  { id: '11643', name: 'Pec pod Sněžkou', lat: 50.691944, lon: 15.728889, elevation: 816 },
  { id: '11457', name: 'Churáňov', lat: 49.068333, lon: 13.615278, elevation: 1118 },
  { id: '11782', name: 'Ostrava Mošnov', lat: 49.691944, lon: 18.112778, elevation: 253 },
  { id: '11787', name: 'Lysá hora', lat: 49.546111, lon: 18.4475, elevation: 1322 },
  { id: '11816', name: 'Bratislava Ivanka (SK)', lat: 48.2, lon: 17.2, elevation: 133 },
  { id: '11968', name: 'Košice (SK)', lat: 48.6667, lon: 21.2167, elevation: 231 },
  { id: '11933', name: 'Štrbské Pleso (SK)', lat: 49.1167, lon: 20.0833, elevation: 1356 },
]

export type BenchmarkStation = (typeof STATIONS)[number]

/** Measured by SHMÚ instead of ČHMÚ: no hourly rain totals and no finished-month history exist there. */
export const SLOVAK_STATION_IDS = new Set(['11816', '11968', '11933'])

export const SLOT_HOURS_UTC = [1, 7, 13, 19]
export const SLOT_MINUTE_UTC = 20

// Commercial and unofficial sources have daily quotas or no agreement at all. Four loads a day
// stay small next to real visitors, at the price of fewer samples than the open models get.
export const LIMITED_SOURCE_STATION_IDS = new Set(['11518', '11723'])
export const LIMITED_SOURCE_SLOT_HOURS_UTC = new Set([7, 19])

/** `id` is the bucket's upper bound in hours, so a one-day-old archived run lands in the same bucket as a live one. */
export const LEAD_BUCKETS = [
  { id: 3, label: '0–3 h' },
  { id: 6, label: '3–6 h' },
  { id: 12, label: '6–12 h' },
  { id: 24, label: '12–24 h' },
  { id: 48, label: '1–2 dny' },
  { id: 72, label: '2–3 dny' },
  { id: 96, label: '3–4 dny' },
  { id: 120, label: '4–5 dní' },
  { id: 144, label: '5–6 dní' },
  { id: 168, label: '6–7 dní' },
  { id: 240, label: '7–10 dní' },
]

export const HORIZON_GROUPS = [
  { id: 'short', label: 'Do 24 h', buckets: [3, 6, 12, 24] },
  { id: 'medium', label: '1–3 dny', buckets: [48, 72] },
  { id: 'long', label: '3–7 dní', buckets: [96, 120, 144, 168] },
]

export function leadBucket(leadHours: number) {
  if (leadHours < 0) return null
  return LEAD_BUCKETS.find((bucket) => leadHours <= bucket.id)?.id ?? null
}

/** Within these a forecast counts as a hit, and a source's reach ends where its average error passes them. */
export const TOLERANCE = { temperature: 2, wind: 5 }

// Single hours punish a shower forecast one hour off as both a miss and a false alarm, and sources
// disagree on whether a step's rain falls before or after its timestamp. Six hours absorbs most of both.
// A window ends at its time: 14:00 means the rain from 8:00 to 14:00, in forecasts and observations alike.
export const RAIN_WINDOW_HOURS = 6
export const RAIN_EVENT_MM = 0.5
export const MIN_USEFUL_ETS = 0.2
// Unheated gauges stay at zero through snowfall, so a cold window has no trustworthy rain total.
export const COLD_GAUGE_CELSIUS = 2

export const SOURCE_CONSENSUS = 'consensus'
export const SOURCE_CONSENSUS_OPEN = 'consensus_open'
export const SOURCE_PERSISTENCE = 'persistence'
export const SOURCE_OPEN_METEO = 'openmeteo'

/**
 * What the code before the December 2026 fixes read wrongly: it dropped every rain window of Aladin with a dry hour
 * sent as -0.0002 mm, and read all of Meteosource an hour late. Those results stay in the file under their own
 * dataset name, which no page asks for, because one total of both readings would describe neither.
 */
export const MISREAD_FIELDS: Record<string, BenchmarkField[]> = {
  aladin: ['rain'],
  meteosource: ['temperature', 'wind', 'rain'],
}
export const MISREAD_DATASET = 'live-before-2026-12-fix'

export const DERIVED_SOURCE_NAMES: Record<string, string> = {
  [SOURCE_CONSENSUS]: 'Konsenzus (všechny zdroje)',
  [SOURCE_CONSENSUS_OPEN]: 'Konsenzus (otevřené zdroje)',
  [SOURCE_PERSISTENCE]: 'Včerejšek (naivní odhad)',
  [SOURCE_OPEN_METEO]: 'Open-Meteo Best Match',
}

/** Open-licence or official forecasts. Everything else is commercial or unofficial. */
export function isOpenSource(provider: { id: string; endpoint?: string; model?: string }) {
  return (
    Boolean(provider.endpoint) ||
    String(provider.model ?? '').includes('ensemble') ||
    provider.id === 'aladin' ||
    provider.id === 'yr'
  )
}

export const RAW_RETENTION_DAYS = 60
export const ARCHIVE_MONTHS = 12
