import { useEffect, useLayoutEffect } from 'react'
import { saveOrForget } from '@/lib/saveOrForget'
import { SKY_COLORS_KEY, SKY_COLOR_NAMES, type SkyColors } from '../utils/skyColor'

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

function colorStatusBar(color: string) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
}

/**
 * Colours the page by the weather. The colours stay for the other pages and, stored, for the first paint of the next
 * visit. While another place loads they stay as well; `isUnknown` takes them away when its weather does not come.
 */
export function useSkyColors(colors: SkyColors | null, isUnknown = false) {
  const signature = colors && JSON.stringify(colors)

  useBrowserLayoutEffect(() => {
    if (!signature) return
    const known: SkyColors = JSON.parse(signature)
    for (const [name, value] of Object.entries(known)) document.documentElement.style.setProperty(name, value)
    colorStatusBar(known['--sky'])
    saveOrForget(SKY_COLORS_KEY, known)
  }, [signature])

  useBrowserLayoutEffect(() => {
    if (!isUnknown) return undefined
    const { style } = document.documentElement
    const before = SKY_COLOR_NAMES.map((name) => [name, style.getPropertyValue(name)])
    for (const [name] of before) style.removeProperty(name)
    return () => before.forEach(([name, value]) => style.getPropertyValue(name) || style.setProperty(name, value))
  }, [isUnknown])

  useEffect(() => () => colorStatusBar(getComputedStyle(document.documentElement).getPropertyValue('--background')), [])
}
