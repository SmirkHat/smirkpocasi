// AbortSignal.timeout is missing on the older iOS versions this PWA still runs on.
export function timeoutSignal(ms: number) {
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms)
  return controller.signal
}

/** Stops waiting when the signal fires, for promises that were started without that signal. */
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    // Older iOS versions abort without a reason.
    const giveUp = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    if (signal.aborted) giveUp()
    signal.addEventListener('abort', giveUp, { once: true })
    promise.then(resolve, reject)
  })
}
