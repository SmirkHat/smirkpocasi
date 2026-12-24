import { useEffect } from 'react'
import { watchShell } from '@/lib/shellHealth'
import { whenIdle } from '@/utils/whenIdle'

/** Client-only extras. SW registration lives in __root.tsx head (PWABuilder-visible). */
export function PwaRegister() {
  useEffect(() => {
    // After the load event: that is when the head script registers the worker.
    const start = () => whenIdle(() => void watchShell())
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
