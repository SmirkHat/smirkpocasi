export const RADAR_SOURCES = ['librewxr', 'chmi', 'opera', 'rainviewer'] as const
export type RadarSource = (typeof RADAR_SOURCES)[number]

export const RADAR_SOURCE_NAMES: Record<RadarSource, string> = {
  librewxr: 'LibreWXR',
  chmi: 'ČHMÚ',
  opera: 'EUMETNET OPERA',
  rainviewer: 'RainViewer',
}

/**
 * What each source is good for: LibreWXR joins the radars of the world and looks ahead, ČHMÚ is the most detailed
 * over Czechia, OPERA covers Europe and RainViewer steps in when the others fail.
 */
export const RADAR_SOURCE_PURPOSES: Record<RadarSource, { label: string; hint: string }> = {
  librewxr: { label: 'Svět', hint: 'Radary z celého světa i s výhledem, LibreWXR' },
  chmi: { label: 'Česko', hint: 'Nejpodrobnější nad Českem, ČHMÚ' },
  opera: { label: 'Evropa', hint: 'EUMETNET OPERA, maximum odrazivosti za 10 minut včetně dopočtených odrazů' },
  rainviewer: { label: 'Záložní', hint: 'Jen naměřené srážky, RainViewer' },
}

export const RADAR_CATALOG_PATHS: Record<RadarSource, string> = {
  librewxr: '/api/librewxr',
  chmi: '/api/chmi-radar?action=frames',
  opera: '/api/opera-radar',
  rainviewer: '/api/rainviewer',
}

/** The source the user chose, in localStorage. */
export const RADAR_SOURCE_KEY = 'smirkpocasi:radar-source'

export const RADAR_PAGE_ZOOM = 9
/** Finer tiles do not exist at RainViewer and hold no more detail at LibreWXR; the map enlarges these. */
export const RADAR_MAX_NATIVE_ZOOM = 7
export const RADAR_TILE_SIZE = 256

export const SATELLITE_LAYERS = [
  { id: 'off', label: 'Vypnuto', layer: null, opacity: 0 },
  { id: 'truecolour', label: 'Oblačnost', layer: 'mtg_fd:rgb_truecolour', opacity: 0.45 },
  { id: 'fog', label: 'Mlha', layer: 'mtg_fd:rgb_fog', opacity: 0.55 },
  { id: 'convection', label: 'Konvekce', layer: 'msg_fes:rgb_convection', opacity: 0.55 },
  { id: 'rdt', label: 'Bouřky RDT', layer: 'msg_fes:rdt', opacity: 0.9 },
  { id: 'cth', label: 'Výška oblačnosti', layer: 'msg_fes:cth', opacity: 0.55 },
] as const

export type SatelliteLayerId = (typeof SATELLITE_LAYERS)[number]['id']
