import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

/** The owner wants a flat and fast page: every one of these also costs a phone time while it starts. */
const EFFECTS = /gradient|shadow-|box-shadow|drop-shadow|text-shadow|backdrop-|blur\(|\bblur-|animate-|@keyframes|\banimation:|\btransition[-:]|\bduration-|mix-blend/

/** Names, not effects: a layer of Leaflet, and an SVG attribute that keeps its spelling. */
const ALLOWED = /leaflet-shadow-pane|gradientUnits/

it('uses no gradients, shadows, glows, blurs or animations', () => {
  const root = new URL('.', import.meta.url)
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(tsx|css)$|early.*\.ts$/.test(file) && !/\.test\./.test(file))
  expect(files.length).toBeGreaterThan(50)
  const found = files.flatMap((file) =>
    readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8')
      .split('\n')
      .flatMap((line, index) => (EFFECTS.test(line.replace(ALLOWED, '')) ? [`${file}:${index + 1} ${line.trim().slice(0, 100)}`] : [])),
  )
  expect(found).toEqual([])
})
