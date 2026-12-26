export const SHOW_FIELD_SOURCES_KEY = 'smirkpocasi:show-field-sources'
export const SHOW_HOURLY_CALCULATIONS_KEY = 'smirkpocasi:show-hourly-calculations'

export function readShowFieldSources(): boolean {
  if (typeof window === 'undefined') return true
  try {
    return localStorage.getItem(SHOW_FIELD_SOURCES_KEY) !== '0'
  } catch {
    return true
  }
}

export function readShowHourlyCalculations(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return localStorage.getItem(SHOW_HOURLY_CALCULATIONS_KEY) === '1'
  } catch {
    return false
  }
}
