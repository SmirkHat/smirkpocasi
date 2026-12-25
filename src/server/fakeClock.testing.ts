import { vi } from 'vitest'

const STEP_MS = 50
/** Longer than anything in the app may take. Without it a promise that never settles would hang until the test times out. */
const LIMIT_MS = 60_000

/**
 * Runs the fake clock until the work is done and says how long that took on it. The app's own time limits then run on
 * the same clock, so a machine that is ten times slower gives the same result. Needs `vi.useFakeTimers()` with every timer.
 */
export async function onFakeClock<T>(work: Promise<T>): Promise<{ value: T; tookMs: number }> {
  const startedAt = Date.now()
  let isDone = false
  const finish = () => (isDone = true)
  work.then(finish, finish)
  while (!isDone) {
    if (Date.now() - startedAt >= LIMIT_MS) throw new Error('Not done after a minute on the fake clock.')
    await vi.advanceTimersByTimeAsync(STEP_MS)
  }
  return { value: await work, tookMs: Date.now() - startedAt }
}
