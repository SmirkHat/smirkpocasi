/** Runs tasks with at most `max` in flight, in the order they were asked for; `isUrgent` ones go before the others. */
export function createParallelLimit(max: number) {
  let running = 0
  const urgent: Array<() => void> = []
  const waiting: Array<() => void> = []

  return async function limited<T>(task: () => Promise<T>, isUrgent = false): Promise<T> {
    if (running < max) running += 1
    else await new Promise<void>((resolve) => (isUrgent ? urgent : waiting).push(resolve))

    try {
      return await task()
    } finally {
      const next = urgent.shift() ?? waiting.shift()
      if (next) next()
      else running -= 1
    }
  }
}
