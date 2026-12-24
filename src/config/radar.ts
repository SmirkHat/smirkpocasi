export const RADAR_SOURCES = ['librewxr', 'chmi', 'rainviewer'] as const
export type RadarSource = (typeof RADAR_SOURCES)[number]

export const RADAR_SOURCE_NAMES: Record<RadarSource, string> = {
  librewxr: 'LibreWXR',
  chmi: 'ČHMÚ',
  rainviewer: 'RainViewer',
}

export const RADAR_CATALOG_PATHS: Record<RadarSource, string> = {
  librewxr: '/api/librewxr',
  chmi: '/api/chmi-radar?action=frames',
  rainviewer: '/api/rainviewer',
}

/** The source the user chose, in localStorage. */
export const RADAR_SOURCE_KEY = 'smirkpocasi:radar-source'

export const RADAR_PAGE_ZOOM = 9
/** Finer tiles do not exist at RainViewer and hold no more detail at LibreWXR; the map enlarges these. */
export const RADAR_MAX_NATIVE_ZOOM = 7
export const RADAR_TILE_SIZE = 256
