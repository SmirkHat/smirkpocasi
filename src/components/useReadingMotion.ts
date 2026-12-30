import { useLayoutEffect, useRef } from 'react'

/** Only the final reading enters the DOM. Cached data stays still when React takes over the early page. */
export function useReadingMotion<T extends HTMLElement = HTMLSpanElement>(value: string | null) {
  const node = useRef<T>(null)
  const previous = useRef(value)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = value
    const element = node.current
    if (!element?.animate || value == null || before === value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const animation = element.animate(
      [{ opacity: 0.35, transform: 'translateY(0.12em)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' },
    )
    return () => animation.cancel()
  }, [value])
  return node
}
