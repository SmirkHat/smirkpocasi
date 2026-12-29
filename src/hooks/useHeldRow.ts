import { useLayoutEffect, useRef } from 'react'
import { DAY_PANEL_PREFIX } from '../components/WeekList'

const rowTop = (key: string) => document.querySelector(`[aria-controls="${DAY_PANEL_PREFIX}${key}"]`)?.getBoundingClientRect().top

/** Opening a day closes the one above it, which would pull the tapped row off the screen. Returns what to call before the change. */
export function useHeldRow(openKey: string | null) {
  const held = useRef<{ key: string; top: number } | null>(null)

  useLayoutEffect(() => {
    if (!held.current) return
    const { key, top } = held.current
    held.current = null
    window.scrollBy({ top: (rowTop(key) ?? top) - top, behavior: 'instant' })
  }, [openKey])

  return (key: string) => {
    const top = rowTop(key)
    held.current = top == null ? null : { key, top }
  }
}
