const CARTO_KEY = (import.meta.env.VITE_CARTO_API_KEY ?? '').trim()
const CARTO_BASE = 'https://{s}.basemaps.cartocdn.com'

function cartoUrl(layer: 'dark_all' | 'dark_nolabels' | 'dark_only_labels') {
  return `${CARTO_BASE}/${layer}/{z}/{x}/{y}.png?key=${encodeURIComponent(CARTO_KEY)}`
}

/**
 * Simplified dark CARTO basemap when a Referer-restricted key is configured at build time;
 * otherwise classic OpenStreetMap tiles darkened with a CSS filter.
 */
export const BASEMAP = CARTO_KEY
  ? {
      origin: 'https://a.basemaps.cartocdn.com',
      radarUrl: cartoUrl('dark_nolabels'),
      labelsUrl: cartoUrl('dark_only_labels'),
      hydroUrl: cartoUrl('dark_all'),
      subdomains: 'abcd',
      maxNativeZoom: 20,
      className: undefined,
      isCarto: true,
    }
  : {
      origin: 'https://tile.openstreetmap.org',
      radarUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      labelsUrl: null,
      hydroUrl: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      subdomains: 'abc',
      maxNativeZoom: 19,
      className: 'osm-dark-tiles',
      isCarto: false,
    }
