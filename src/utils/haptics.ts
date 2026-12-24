/** Light device feedback where Vibration API exists (mostly Android). */

export function hapticLight() {
  try {
    navigator.vibrate?.(10)
  } catch {
    // ignore
  }
}

export function hapticMedium() {
  try {
    navigator.vibrate?.(20)
  } catch {
    // ignore
  }
}
