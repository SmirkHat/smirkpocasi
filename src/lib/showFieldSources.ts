export const SHOW_FIELD_SOURCES_KEY = 'smirkpocasi:show-field-sources'

export function readShowFieldSources(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return localStorage.getItem(SHOW_FIELD_SOURCES_KEY) === '1'
  } catch {
    return false
  }
}
