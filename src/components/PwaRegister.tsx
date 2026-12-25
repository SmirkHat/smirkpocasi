import { useEffect } from 'react'
import { removeRetiredStorage } from '@/lib/retiredStorage'
import { watchShell } from '@/lib/shellHealth'
import { useUiStore } from '@/store/uiStore'
import { whenIdle } from '@/utils/whenIdle'

/** Client-only extras. SW registration lives in __root.tsx head (PWABuilder-visible). */
export function PwaRegister() {
  const openLocationPicker = useUiStore((state) => state.openLocationPicker)

  useEffect(() => {
    // The "Lokace" shortcut of the installed app. Named utm_*, because the worker ignores those
    // parameters and can open the page from its cache.
    if (new URLSearchParams(window.location.search).get('utm_content') !== 'lokace') return
    window.history.replaceState(window.history.state, '', window.location.pathname)
    openLocationPicker()
  }, [openLocationPicker])

  useEffect(() => {
    // After the load event: that is when the head script registers the worker.
    const start = () => whenIdle(() => {
        removeRetiredStorage()
        void watchShell()
      })
    if (document.readyState === 'complete') start()
    else window.addEventListener('load', start, { once: true })
    return () => window.removeEventListener('load', start)
  }, [])

  useEffect(() => {
    // iOS Safari: block multi-finger page zoom gestures (viewport meta covers most cases).
    const blockGesture = (event: Event) => event.preventDefault()
    document.addEventListener('gesturestart', blockGesture, { passive: false })
    document.addEventListener('gesturechange', blockGesture, { passive: false })

    return () => {
      document.removeEventListener('gesturestart', blockGesture)
      document.removeEventListener('gesturechange', blockGesture)
    }
  }, [])

  useEffect(() => {
    // Older versions kept radar tiles here for a week; no service worker rule deletes them any more.
    if ('caches' in window) void caches.delete('smirkpocasi-map-tiles').catch(() => false)
  }, [])

  return null
}
