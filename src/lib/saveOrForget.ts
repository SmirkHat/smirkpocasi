/** Saves a cache entry. When it does not fit, the old one goes, so that it is not taken for the new one later. */
export function saveOrForget(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    try {
      localStorage.removeItem(key)
    } catch {
      // Site data is blocked: nothing is saved and nothing has to go.
    }
  }
}
