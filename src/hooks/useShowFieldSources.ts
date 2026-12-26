import { useCallback, useSyncExternalStore } from 'react'
import {
  SHOW_FIELD_SOURCES_KEY,
  SHOW_HOURLY_CALCULATIONS_KEY,
  readShowFieldSources,
  readShowHourlyCalculations,
} from '@/lib/showFieldSources'

function useStoredToggle(key: string, eventName: string, read: () => boolean, serverValue: boolean) {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === 'undefined') return () => {}

      const onStorage = (event: StorageEvent) => {
        if (event.key === key || event.key === null) onStoreChange()
      }

      window.addEventListener('storage', onStorage)
      window.addEventListener(eventName, onStoreChange)
      return () => {
        window.removeEventListener('storage', onStorage)
        window.removeEventListener(eventName, onStoreChange)
      }
    },
    [key, eventName],
  )

  const enabled = useSyncExternalStore(subscribe, read, () => serverValue)

  const setEnabled = useCallback(
    (next: boolean) => {
      try {
        localStorage.setItem(key, next ? '1' : '0')
      } catch {
        // Ignore quota / private mode failures; UI still updates via event below if set failed mid-way.
      }
      window.dispatchEvent(new Event(eventName))
    },
    [key, eventName],
  )

  return { enabled, setEnabled }
}

/** Show which providers fed each consensus value (enabled by default; rides in compact payload). */
export function useShowFieldSources() {
  return useStoredToggle(
    SHOW_FIELD_SOURCES_KEY,
    'smirkpocasi:show-field-sources-change',
    readShowFieldSources,
    true,
  )
}

/** Nerd-zone preference: load `view=full` for per-hour calculation breakdowns in the forecast chart. */
export function useShowHourlyCalculations() {
  return useStoredToggle(
    SHOW_HOURLY_CALCULATIONS_KEY,
    'smirkpocasi:show-hourly-calculations-change',
    readShowHourlyCalculations,
    false,
  )
}
