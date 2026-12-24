export type AnswerStage = { afterMs: number; ready: () => boolean }

/**
 * Resolves when every task has finished, or earlier once a stage has both its time and its `ready` condition.
 * Tasks must not reject. Unfinished tasks keep running in the background.
 */
export function settleWithQuorum(tasks: Promise<unknown>[], stages: AnswerStage[]): Promise<void> {
  return new Promise((resolve) => {
    const reached = new Set<AnswerStage>()
    const timers = stages.map((stage) =>
      setTimeout(() => {
        reached.add(stage)
        check()
      }, stage.afterMs),
    )

    function finish() {
      timers.forEach(clearTimeout)
      resolve()
    }

    function check() {
      if ([...reached].some((stage) => stage.ready())) finish()
    }

    tasks.forEach((task) => task.then(check))
    Promise.all(tasks).then(finish)
  })
}
