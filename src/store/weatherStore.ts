import { create } from 'zustand'

export type WeatherLocation = {
  name: string
  lat: number
  lon: number
  label?: string
  /** The name the photo is looked up by, when it says more than `name` or came first. */
  fullName?: string
  source?: string
  accuracyMeters?: number
  population?: number
  /** The real name is still being looked up from the coordinates. Never persisted. */
  pendingName?: boolean
}

type WeatherStore = {
  location: WeatherLocation
  favorites: WeatherLocation[]
  hydrated: boolean
  /** Waiting for GPS to answer; a better position may still replace the current one. */
  locating: boolean
  setLocating: (locating: boolean) => void
  hydrateFromStorage: () => void
  setLocation: (location: WeatherLocation) => void
  addFavorite: (location: WeatherLocation) => void
  removeFavorite: (location: WeatherLocation) => void
  /** Takes a removal back. `order` is the list as it was before, so the place returns where it stood. */
  restoreFavorite: (location: WeatherLocation, order: WeatherLocation[]) => void
}

const FAVORITES_KEY = 'smirkpocasi:favorites'
export const LOCATION_KEY = 'smirkpocasi:selected-location'

export const DEFAULT_LOCATION: WeatherLocation = {
  name: 'Praha',
  lat: 50.0755,
  lon: 14.4378,
  population: 1_300_000,
  source: 'default',
}

const defaultLocation = DEFAULT_LOCATION

/** With site data blocked, the browser throws at the mere mention of `localStorage`, in `typeof` as well. */
function canUseStorage() {
  try {
    return typeof window !== 'undefined' && typeof localStorage !== 'undefined'
  } catch {
    return false
  }
}

function readJson<T>(key: string, fallback: T): T {
  if (!canUseStorage()) return fallback
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown) {
  if (!canUseStorage()) return
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Full or blocked storage only costs persistence; the app keeps working from memory.
  }
}

/** Storage may hold anything: another version wrote it, or the browser damaged it. */
function isPlace(saved: Partial<WeatherLocation> | null | undefined): saved is WeatherLocation {
  return Number.isFinite(saved?.lat) && Number.isFinite(saved?.lon) && typeof saved?.name === 'string' && saved.name !== ''
}

function readSavedLocation() {
  const saved = readJson<WeatherLocation | null>(LOCATION_KEY, null)
  return isPlace(saved) ? saved : null
}

function readFavorites() {
  const saved = readJson<unknown>(FAVORITES_KEY, null)
  return Array.isArray(saved) ? saved.filter(isPlace) : [defaultLocation]
}

export function hasSavedLocation() {
  return readSavedLocation() != null
}

export const useWeatherStore = create<WeatherStore>((set, get) => ({
  location: defaultLocation,
  favorites: [defaultLocation],
  hydrated: false,
  locating: false,
  setLocating(locating) {
    set({ locating })
  },
  hydrateFromStorage() {
    // Without storage this has to end as well: the weather is not asked for before.
    if (get().hydrated || typeof window === 'undefined') return
    const current = get().location
    set({
      // First launch hydrates right after detection published, with state storage cannot hold.
      location: current === defaultLocation ? (readSavedLocation() ?? current) : current,
      favorites: readFavorites(),
      hydrated: true,
    })
  },
  setLocation(location) {
    writeJson(LOCATION_KEY, { ...location, pendingName: undefined })
    set({ location })
  },
  addFavorite(location) {
    const exists = get().favorites.some(
      (item) =>
        item.name === location.name ||
        (item.lat === location.lat && item.lon === location.lon),
    )
    if (exists) return

    const favorites = [location, ...get().favorites].slice(0, 10)
    writeJson(FAVORITES_KEY, favorites)
    set({ favorites })
  },
  removeFavorite(location) {
    const favorites = get().favorites.filter((item) => item.name !== location.name)
    writeJson(FAVORITES_KEY, favorites)
    set({ favorites })
  },
  restoreFavorite(location, order) {
    const kept = new Set(get().favorites.map((item) => item.name))
    const favorites = order.filter((item) => item.name === location.name || kept.has(item.name))
    writeJson(FAVORITES_KEY, favorites)
    set({ favorites })
  },
}))
