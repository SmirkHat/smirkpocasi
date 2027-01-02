import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

/** Only the navigation can soften content scrolling behind it. */
const EFFECTS = /gradient|shadow-|box-shadow|drop-shadow|text-shadow|backdrop-|blur\(|\bblur-/i
const NAV_FILTER = /(?:-webkit-)?backdrop-filter:\s*(?:blur\(\d+px\)|none)/g

/**
 * Names, not effects: a layer of Leaflet, and an SVG attribute that keeps its spelling. The one real shadow separates
 * white text from the aerial photo.
 */
const ALLOWED = /leaflet-shadow-pane|gradientUnits|text-shadow:\s*(?:var\(--sky-shadow\)|none)/

it('keeps the interface flat apart from the navigation backdrop', () => {
  const root = new URL('.', import.meta.url)
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(tsx|css)$|early.*\.ts$/.test(file) && !/\.test\./.test(file))
  expect(files.length).toBeGreaterThan(50)
  const found = files.flatMap((file) => {
    const path = file.replaceAll('\\', '/')
    const source = readFileSync(new URL(path, root), 'utf8')
    return (path === 'components/navigation.css' ? source.replace(NAV_FILTER, '') : source)
      .split('\n')
      .flatMap((line, index) => (EFFECTS.test(line.replace(ALLOWED, '')) ? [`${file}:${index + 1} ${line.trim().slice(0, 100)}`] : []))
  })
  expect(found).toEqual([])
})

it('respects prefers-reduced-motion in global styles', () => {
  const css = readFileSync(new URL('styles.css', import.meta.url), 'utf8')
  expect(css).toContain('@media (prefers-reduced-motion: reduce)')
})
