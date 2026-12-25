export const RADAR_SOURCES = ['librewxr', 'chmi', 'rainviewer'] as const
export type RadarSource = (typeof RADAR_SOURCES)[number]

export const RADAR_SOURCE_NAMES: Record<RadarSource, string> = {
  librewxr: 'LibreWXR',
  chmi: 'ČHMÚ',
  rainviewer: 'RainViewer',
}

/**
 * What each source is good for: LibreWXR joins the radars of the world and looks ahead, ČHMÚ is the most detailed
 * over Czechia, RainViewer only measures and steps in when the others fail.
 */
export const RADAR_SOURCE_PURPOSES: Record<RadarSource, { label: string; hint: string }> = {
  librewxr: { label: 'Svět', hint: 'Radary z celého světa i s výhledem, LibreWXR' },
  chmi: { label: 'Česko', hint: 'Nejpodrobnější nad Českem, ČHMÚ' },
  rainviewer: { label: 'Záložní', hint: 'Jen naměřené srážky, RainViewer' },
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
