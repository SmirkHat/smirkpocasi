import { useEffect, useLayoutEffect } from 'react'
import { saveOrForget } from '@/lib/saveOrForget'
import { SKY_COLORS_KEY, type SkyColors } from '../utils/skyColor'

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

function colorStatusBar(color: string) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
}

/** Colours the page by the weather. The colours stay for the other pages and, stored, for the first paint of the next visit. */
export function useSkyColors(colors: SkyColors | null) {
  const signature = colors && JSON.stringify(colors)

  useBrowserLayoutEffect(() => {
    if (!signature) return
    const known: SkyColors = JSON.parse(signature)
    for (const [name, value] of Object.entries(known)) document.documentElement.style.setProperty(name, value)
    colorStatusBar(known['--sky'])
    saveOrForget(SKY_COLORS_KEY, known)
  }, [signature])

  useEffect(() => () => colorStatusBar(getComputedStyle(document.documentElement).getPropertyValue('--background')), [])
}
