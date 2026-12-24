export const RECOVERY_KEY = 'smirkpocasi:last-recovery'
export const RECOVERY_PAUSE_MS = 10 * 60 * 1000

/**
 * May the app reload itself to repair a missing file? Once per ten minutes in a tab. The time has to
 * outlive the reload: a file that keeps failing would otherwise reload the page every second, and
 * each load asks for weather, which costs provider quota. Buttons do not ask.
 */
export function claimAutomaticRecovery(now = Date.now()) {
  try {
    const last = Number(sessionStorage.getItem(RECOVERY_KEY))
    if (last && Math.abs(now - last) < RECOVERY_PAUSE_MS) return false
    sessionStorage.setItem(RECOVERY_KEY, String(now))
    return true
  } catch {
    // Without storage the limit cannot be kept.
    return false
  }
}
