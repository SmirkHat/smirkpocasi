import { startTransition, useEffect, useState } from 'react'

/**
 * Follows `condition` to true one paint later, in a render React may interrupt. Lets the few numbers
 * people came for appear before the cards, charts and tables below them are built.
 */
export function useAfterPaint(condition: boolean) {
  // Coming back to a page whose data is already here shows all of it at once, without placeholders.
  const [painted, setPainted] = useState(condition)

  useEffect(() => {
    startTransition(() => setPainted(condition))
  }, [condition])

  return condition && painted
}
